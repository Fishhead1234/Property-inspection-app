import { fromReportType, toReportType, type InspectionReport, type ReportType } from '../types/inspection';
import { getSupabaseClient } from './supabaseClient';
import { getAllReports, saveReport } from './storageService';
import type { User } from '@supabase/supabase-js';

const SYNCED_TIMESTAMPS_KEY = 'inspecta_cloud_synced_timestamps';

function getSyncedTimestamps(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SYNCED_TIMESTAMPS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveSyncedTimestamps(map: Record<string, string>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SYNCED_TIMESTAMPS_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota errors
  }
}

export interface CloudSyncStatus {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  syncError: string | null;
}

function isBase64ImageDataUrl(value: string): boolean {
  return /^data:image\/[a-zA-Z0-9.+-]+;base64,/i.test(value);
}

/**
 * Ensures we never push base64 photo blobs into Supabase JSONB.
 * Only public image URLs (e.g. Cloudflare R2 URLs) are synced to Supabase.
 */
function sanitizeReportForCloud(report: InspectionReport): InspectionReport {
  let strippedCount = 0;
  const sanitizedAreas = report.areas.map((area) => ({
    ...area,
    items: (area.items || []).map((item) => {
      if (item.photo && (!item.photo.dataUrl || isBase64ImageDataUrl(item.photo.dataUrl))) {
        strippedCount++;
        const { photo: _removed, ...rest } = item;
        return rest;
      }
      return item;
    }),
    photos: (area.photos || []).filter((photo) => {
      if (!photo.dataUrl || isBase64ImageDataUrl(photo.dataUrl)) {
        strippedCount++;
        return false;
      }
      return true;
    })
  }));

  if (strippedCount > 0) {
    console.warn(
      `Skipped ${strippedCount} base64 photo(s) from Supabase sync to prevent database bloat. Only R2 URLs are saved in Supabase.`
    );
  }

  return {
    ...report,
    reportType: report.reportType || toReportType(report.inspectionType),
    areas: sanitizedAreas
  };
}

export async function syncReportToCloud(
  report: InspectionReport,
  user: User | null = null
): Promise<{ success: boolean; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'Cloud database not connected.' };
  }

  try {
    const cloudSafeReport = sanitizeReportForCloud(report);
    const reportType = cloudSafeReport.reportType || toReportType(cloudSafeReport.inspectionType);
    const basePayload = {
      id: cloudSafeReport.id,
      user_id: user ? user.id : null,
      user_email: user ? (user.email || 'authenticated-user') : 'team-shared',
      property_address: cloudSafeReport.propertyAddress || 'Untitled Property',
      report_json: cloudSafeReport,
      updated_at: new Date().toISOString()
    };

    const extendedPayload = {
      ...basePayload,
      report_type: reportType,
      linked_move_in_id: cloudSafeReport.linkedMoveInId || null,
      landlord_signature_url: cloudSafeReport.landlordSignatureUrl || null,
      tenant_signature_url: cloudSafeReport.tenantSignatureUrl || null,
      signed_at: cloudSafeReport.signedAt || null,
      is_locked: Boolean(cloudSafeReport.isLocked),
      property_pack_url: cloudSafeReport.propertyPackUrl || null
    };

    const { error } = await client
      .from('inspections')
      .upsert(extendedPayload, { onConflict: 'id' });

    if (error) {
      // Graceful fallback if the Condition Locker SQL migration has not been executed yet
      if (error.message.includes('column') || error.code === '42703' || error.code === 'PGRST204') {
        console.warn('Condition Locker DB columns not found yet; syncing report_json only. Run supabase-migration-condition-locker.sql.');
        const fallback = await client
          .from('inspections')
          .upsert(basePayload, { onConflict: 'id' });

        if (fallback.error) {
          console.error('Failed to sync report to Supabase:', fallback.error);
          return { success: false, error: fallback.error.message };
        }
        const syncedMap = getSyncedTimestamps();
        syncedMap[cloudSafeReport.id] = basePayload.updated_at;
        saveSyncedTimestamps(syncedMap);
        return { success: true, error: null };
      }

      console.error('Failed to sync report to Supabase:', error);
      return { success: false, error: error.message };
    }

    const syncedMap = getSyncedTimestamps();
    syncedMap[cloudSafeReport.id] = basePayload.updated_at;
    saveSyncedTimestamps(syncedMap);
    return { success: true, error: null };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Exception syncing report to Supabase:', err);
    return { success: false, error: msg };
  }
}

interface CloudInspectionRow {
  id: string;
  property_address?: string;
  report_type?: ReportType | null;
  linked_move_in_id?: string | null;
  landlord_signature_url?: string | null;
  tenant_signature_url?: string | null;
  signed_at?: string | null;
  is_locked?: boolean | null;
  property_pack_url?: string | null;
  report_json?: InspectionReport | null;
  updated_at?: string;
}

export async function fetchReportsFromCloud(options?: { forceFullSync?: boolean }): Promise<{
  reports: InspectionReport[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { reports: [], error: 'Supabase client not initialized.' };
  }

  try {
    // Step 1: Lightweight metadata-only query (id + updated_at) to avoid re-downloading
    // unchanged report_json payloads and burning Supabase egress.
    const metaQuery = await client
      .from('inspections')
      .select('id, updated_at')
      .order('updated_at', { ascending: false });

    if (metaQuery.error) {
      console.warn('Error checking report metadata from Supabase:', metaQuery.error.message);
      return { reports: [], error: metaQuery.error.message };
    }

    const remoteMeta = (metaQuery.data || []) as Array<{ id: string; updated_at?: string }>;
    if (remoteMeta.length === 0) {
      return { reports: [], error: null };
    }

    const localReports = await getAllReports().catch(() => []);
    const localIds = new Set(localReports.map((r) => r.id));
    const syncedMap = getSyncedTimestamps();

    const idsToFetch = options?.forceFullSync
      ? remoteMeta.map((row) => row.id)
      : remoteMeta
          .filter((row) => {
            if (!localIds.has(row.id)) return true;
            if (!row.updated_at) return false;
            return syncedMap[row.id] !== row.updated_at;
          })
          .map((row) => row.id);

    // Nothing new or changed in the cloud — skip downloading full report_json rows
    if (idsToFetch.length === 0) {
      return { reports: [], error: null };
    }

    // Step 2: Fetch full payloads ONLY for new or updated reports
    let rows: CloudInspectionRow[] | null = null;
    const extendedQuery = await client
      .from('inspections')
      .select(
        'id, property_address, report_type, linked_move_in_id, landlord_signature_url, tenant_signature_url, signed_at, is_locked, property_pack_url, report_json, updated_at'
      )
      .in('id', idsToFetch)
      .order('updated_at', { ascending: false });

    if (extendedQuery.error) {
      if (
        extendedQuery.error.message.includes('column') ||
        extendedQuery.error.code === '42703' ||
        extendedQuery.error.code === 'PGRST204'
      ) {
        const fallbackQuery = await client
          .from('inspections')
          .select('id, property_address, report_json, updated_at')
          .in('id', idsToFetch)
          .order('updated_at', { ascending: false });

        if (fallbackQuery.error) {
          console.warn('Error fetching reports from Supabase:', fallbackQuery.error.message);
          return { reports: [], error: fallbackQuery.error.message };
        }
        rows = (fallbackQuery.data as CloudInspectionRow[]) || [];
      } else {
        console.warn('Error fetching reports from Supabase:', extendedQuery.error.message);
        return { reports: [], error: extendedQuery.error.message };
      }
    } else {
      rows = (extendedQuery.data as CloudInspectionRow[]) || [];
    }

    const cloudReports: InspectionReport[] = [];
    for (const row of rows) {
      if (row.report_json) {
        const raw = row.report_json;
        const resolvedReportType = row.report_type || raw.reportType || toReportType(raw.inspectionType);
        const report: InspectionReport = {
          ...raw,
          reportType: resolvedReportType,
          inspectionType: raw.inspectionType || fromReportType(resolvedReportType),
          linkedMoveInId: row.linked_move_in_id ?? raw.linkedMoveInId ?? null,
          landlordSignatureUrl: row.landlord_signature_url ?? raw.landlordSignatureUrl ?? null,
          tenantSignatureUrl: row.tenant_signature_url ?? raw.tenantSignatureUrl ?? null,
          signedAt: row.signed_at ?? raw.signedAt ?? null,
          isLocked: Boolean(row.is_locked ?? raw.isLocked ?? false),
          propertyPackUrl: row.property_pack_url ?? raw.propertyPackUrl ?? null
        };
        cloudReports.push(report);
        // Mirror to local IndexedDB for fast offline retrieval
        await saveReport(report).catch(() => {});
        if (row.updated_at) {
          syncedMap[row.id] = row.updated_at;
        }
      }
    }

    saveSyncedTimestamps(syncedMap);
    return { reports: cloudReports, error: null };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { reports: [], error: msg };
  }
}

export async function deleteReportFromCloud(
  reportId: string
): Promise<{ success: boolean; error: string | null }> {
  const client = getSupabaseClient();
  if (!client) {
    return { success: false, error: 'Supabase client not initialized.' };
  }

  try {
    const { error } = await client
      .from('inspections')
      .delete()
      .eq('id', reportId);

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { success: false, error: msg };
  }
}
