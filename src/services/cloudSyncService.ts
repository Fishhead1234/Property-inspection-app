import type { InspectionReport } from '../types/inspection';
import { getSupabaseClient } from './supabaseClient';
import { saveReport } from './storageService';
import type { User } from '@supabase/supabase-js';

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
    const payload = {
      id: cloudSafeReport.id,
      user_id: user ? user.id : null,
      user_email: user ? (user.email || 'authenticated-user') : 'team-shared',
      property_address: cloudSafeReport.propertyAddress || 'Untitled Property',
      report_json: cloudSafeReport,
      updated_at: new Date().toISOString()
    };

    const { error } = await client
      .from('inspections')
      .upsert(payload, { onConflict: 'id' });

    if (error) {
      console.error('Failed to sync report to Supabase:', error);
      return { success: false, error: error.message };
    }

    return { success: true, error: null };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Exception syncing report to Supabase:', err);
    return { success: false, error: msg };
  }
}

export async function fetchReportsFromCloud(): Promise<{
  reports: InspectionReport[];
  error: string | null;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { reports: [], error: 'Supabase client not initialized.' };
  }

  try {
    const { data, error } = await client
      .from('inspections')
      .select('id, property_address, report_json, updated_at')
      .order('updated_at', { ascending: false });

    if (error) {
      console.warn('Error fetching reports from Supabase:', error.message);
      return { reports: [], error: error.message };
    }

    const cloudReports: InspectionReport[] = [];
    if (data && Array.isArray(data)) {
      for (const row of data) {
        if (row.report_json) {
          const report = row.report_json as InspectionReport;
          cloudReports.push(report);
          // Mirror to local IndexedDB for fast offline retrieval
          await saveReport(report).catch(() => {});
        }
      }
    }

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
