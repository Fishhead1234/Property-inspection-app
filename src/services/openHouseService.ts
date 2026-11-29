import type { InspectionReport, PropertyPackFile } from '../types/inspection';
import { getSupabaseClient } from './supabaseClient';
import { getReport } from './storageService';

export type InterestLevel = 'Pre-approved' | 'Just Browsing' | 'Needs Agent';

export const INTEREST_LEVELS: InterestLevel[] = [
  'Pre-approved',
  'Just Browsing',
  'Needs Agent'
];

export interface OpenHouseLead {
  id: string;
  property_id: string;
  full_name: string;
  email: string;
  phone: string;
  interest_level: InterestLevel;
  notes: string;
  created_at: string;
}

export interface PublicPropertyPreview {
  id: string;
  propertyAddress: string;
  coverPhotoUrl: string | null;
  propertyPackUrl: string | null;
  propertyPackFiles: PropertyPackFile[];
  agentName: string;
  agentCompany: string;
  agentEmail: string;
  agentPhone: string;
}

const LOCAL_LEADS_PREFIX = 'inspectnow_open_house_leads_';

function getLocalLeads(propertyId: string): OpenHouseLead[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_LEADS_PREFIX + propertyId);
    return raw ? (JSON.parse(raw) as OpenHouseLead[]) : [];
  } catch {
    return [];
  }
}

function saveLocalLead(propertyId: string, lead: OpenHouseLead) {
  if (typeof window === 'undefined') return;
  try {
    const existing = getLocalLeads(propertyId);
    const updated = [lead, ...existing.filter((l) => l.id !== lead.id)];
    localStorage.setItem(LOCAL_LEADS_PREFIX + propertyId, JSON.stringify(updated));
  } catch {
    // Ignore localStorage quota errors
  }
}

export function extractCoverPhotoUrl(report: InspectionReport): string | null {
  for (const area of report.areas || []) {
    if (area.photos && area.photos.length > 0 && area.photos[0].dataUrl) {
      return area.photos[0].dataUrl;
    }
    for (const item of area.items || []) {
      if (item.photo?.dataUrl) {
        return item.photo.dataUrl;
      }
    }
  }
  return null;
}

export function reportToPublicPreview(report: InspectionReport): PublicPropertyPreview {
  const files = report.propertyPackFiles || [];
  return {
    id: report.id,
    propertyAddress: report.propertyAddress || 'Open House Property',
    coverPhotoUrl: extractCoverPhotoUrl(report),
    propertyPackUrl: report.propertyPackUrl || files[0]?.url || null,
    propertyPackFiles: files,
    agentName: report.inspectorName || 'Property Agent',
    agentCompany: report.inspectorCompany || 'InspectNow',
    agentEmail: report.inspectorEmail || '',
    agentPhone: report.inspectorPhone || ''
  };
}

/**
 * Fetches property details for the public /open-house/[propertyId] visitor page.
 * Reads from Supabase first, falling back to local IndexedDB for same-device / offline previews.
 */
export async function fetchPublicPropertyForOpenHouse(
  propertyId: string
): Promise<PublicPropertyPreview | null> {
  const client = getSupabaseClient();
  if (client) {
    try {
      const { data, error } = await client
        .from('inspections')
        .select('id, property_address, property_pack_url, report_json')
        .eq('id', propertyId)
        .maybeSingle();

      if (!error && data) {
        const json = (data.report_json || {}) as Partial<InspectionReport>;
        const fullReport = {
          ...json,
          id: data.id,
          propertyAddress: data.property_address || json.propertyAddress || 'Open House Property',
          propertyPackUrl: data.property_pack_url || json.propertyPackUrl || null
        } as InspectionReport;
        return reportToPublicPreview(fullReport);
      }

      // Fallback if property_pack_url column not migrated yet
      if (error && (error.message.includes('column') || error.code === '42703' || error.code === 'PGRST204')) {
        const fallback = await client
          .from('inspections')
          .select('id, property_address, report_json')
          .eq('id', propertyId)
          .maybeSingle();

        if (!fallback.error && fallback.data) {
          const json = (fallback.data.report_json || {}) as Partial<InspectionReport>;
          const fullReport = {
            ...json,
            id: fallback.data.id,
            propertyAddress: fallback.data.property_address || json.propertyAddress || 'Open House Property'
          } as InspectionReport;
          return reportToPublicPreview(fullReport);
        }
      }
    } catch (err) {
      console.warn('Could not load property from Supabase for open house:', err);
    }
  }

  // Fallback to local IndexedDB
  const localReport = await getReport(propertyId).catch(() => undefined);
  if (localReport) {
    return reportToPublicPreview(localReport);
  }

  return null;
}

/**
 * Uploads a Property Pack document (PDF, Word, ZIP, or image) directly to Cloudflare R2 via /api/upload-url.
 */
export async function uploadPropertyPackFileToR2(
  file: File,
  propertyId: string
): Promise<PropertyPackFile> {
  let contentType = file.type;
  if (!contentType) {
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (ext === 'pdf') contentType = 'application/pdf';
    else if (ext === 'docx') contentType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (ext === 'doc') contentType = 'application/msword';
    else if (ext === 'zip') contentType = 'application/zip';
    else if (ext === 'png') contentType = 'image/png';
    else if (ext === 'webp') contentType = 'image/webp';
    else contentType = 'image/jpeg';
  }

  const presignRes = await fetch('/api/upload-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contentType,
      fileName: file.name,
      reportId: propertyId
    })
  });

  if (!presignRes.ok) {
    const errBody = (await presignRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Could not get R2 upload URL (HTTP ${presignRes.status})`);
  }

  const { uploadUrl, publicUrl } = (await presignRes.json()) as {
    uploadUrl: string;
    publicUrl: string;
  };

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file
  });

  if (!putRes.ok) {
    throw new Error(`Failed to upload Property Pack file to R2 (HTTP ${putRes.status})`);
  }

  return {
    id: 'pack_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    name: file.name,
    url: publicUrl,
    size: file.size,
    contentType,
    uploadedAt: new Date().toISOString()
  };
}

export interface SubmitLeadInput {
  property: PublicPropertyPreview;
  fullName: string;
  email: string;
  phone: string;
  interestLevel: InterestLevel;
  notes: string;
}

export interface SubmitLeadResult {
  lead: OpenHouseLead;
  savedToCloud: boolean;
  emailSent: boolean;
  emailMessage?: string;
}

/**
 * Submits a visitor sign-in lead to Supabase `open_house_leads`, mirrors locally for Kiosk resilience,
 * and triggers /api/send-pack (Resend) to email the Property Pack link.
 */
export async function submitOpenHouseLead(input: SubmitLeadInput): Promise<SubmitLeadResult> {
  const newLead: OpenHouseLead = {
    id: typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : 'lead_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    property_id: input.property.id,
    full_name: input.fullName.trim(),
    email: input.email.trim(),
    phone: input.phone.trim(),
    interest_level: input.interestLevel,
    notes: input.notes.trim(),
    created_at: new Date().toISOString()
  };

  let savedToCloud = false;
  const client = getSupabaseClient();
  if (client) {
    try {
      const { error } = await client.from('open_house_leads').insert({
        id: newLead.id,
        property_id: newLead.property_id,
        full_name: newLead.full_name,
        email: newLead.email,
        phone: newLead.phone || null,
        interest_level: newLead.interest_level,
        notes: newLead.notes || null
      });

      if (!error) {
        savedToCloud = true;
      } else {
        console.warn('Supabase open_house_leads insert warning:', error.message);
      }
    } catch (err) {
      console.warn('Supabase open_house_leads insert exception:', err);
    }
  }

  // Always save locally as backup (especially useful for offline iPad Kiosk sessions)
  saveLocalLead(input.property.id, newLead);

  // Trigger /api/send-pack (Resend) in a non-blocking manner so the unlock screen is instant
  let emailSent = false;
  let emailMessage: string | undefined;

  const hasPack = Boolean(input.property.propertyPackUrl || input.property.propertyPackFiles.length > 0);
  if (hasPack) {
    try {
      const res = await fetch('/api/send-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorName: newLead.full_name,
          visitorEmail: newLead.email,
          propertyAddress: input.property.propertyAddress,
          propertyPackUrl: input.property.propertyPackUrl || input.property.propertyPackFiles[0]?.url || '',
          propertyPackFiles: input.property.propertyPackFiles.map((f) => ({ name: f.name, url: f.url })),
          agentName: input.property.agentName,
          agentCompany: input.property.agentCompany,
          agentEmail: input.property.agentEmail,
          agentPhone: input.property.agentPhone
        })
      });
      const data = (await res.json().catch(() => ({}))) as { sent?: boolean; message?: string };
      emailSent = Boolean(data.sent);
      emailMessage = data.message;
    } catch {
      emailSent = false;
    }
  }

  return {
    lead: newLead,
    savedToCloud,
    emailSent,
    emailMessage
  };
}

/**
 * Fetches leads for a property (authenticated owner via Supabase RLS, merged with local Kiosk leads).
 */
export async function fetchLeadsForProperty(propertyId: string): Promise<{
  leads: OpenHouseLead[];
  error: string | null;
}> {
  const localLeads = getLocalLeads(propertyId);
  const client = getSupabaseClient();

  if (!client) {
    return { leads: localLeads, error: null };
  }

  try {
    const { data, error } = await client
      .from('open_house_leads')
      .select('id, property_id, full_name, email, phone, interest_level, notes, created_at')
      .eq('property_id', propertyId)
      .order('created_at', { ascending: false });

    if (error) {
      return { leads: localLeads, error: error.message };
    }

    const cloudLeads = (data || []) as OpenHouseLead[];
    const seen = new Set(cloudLeads.map((l) => l.id));
    const merged = [
      ...cloudLeads,
      ...localLeads.filter((l) => !seen.has(l.id))
    ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    return { leads: merged, error: null };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { leads: localLeads, error: msg };
  }
}

function escapeCsvCell(value: string): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * 1-tap CSV export of open house leads.
 */
export function exportLeadsToCsv(leads: OpenHouseLead[], propertyAddress: string): void {
  const headers = ['Full Name', 'Email', 'Phone', 'Interest Level', 'Notes', 'Signed In (UTC)'];
  const rows = leads.map((lead) => [
    lead.full_name,
    lead.email,
    lead.phone || '',
    lead.interest_level,
    lead.notes || '',
    new Date(lead.created_at).toISOString()
  ]);

  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const cleanAddr = (propertyAddress || 'Property').replace(/[^a-zA-Z0-9]/g, '_');
  const dateStr = new Date().toISOString().split('T')[0];
  a.href = url;
  a.download = `OpenHouse_Leads_${cleanAddr}_${dateStr}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Manually sends the Property Pack email to a specific open house lead via /api/send-pack (Resend).
 */
export async function sendPropertyPackToLead(
  report: InspectionReport,
  lead: OpenHouseLead
): Promise<{ sent: boolean; message: string }> {
  const files = report.propertyPackFiles || [];
  const primaryUrl = report.propertyPackUrl || files[0]?.url || '';

  if (!primaryUrl && files.length === 0) {
    return {
      sent: false,
      message: 'Please paste a Property Pack link or upload property files above before sending.'
    };
  }

  const res = await fetch('/api/send-pack', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      visitorName: lead.full_name,
      visitorEmail: lead.email,
      propertyAddress: report.propertyAddress || 'Open House Property',
      propertyPackUrl: primaryUrl,
      propertyPackFiles: files.map((f) => ({ name: f.name, url: f.url })),
      agentName: report.inspectorName || 'Property Agent',
      agentCompany: report.inspectorCompany || 'InspectNow',
      agentEmail: report.inspectorEmail || '',
      agentPhone: report.inspectorPhone || ''
    })
  });

  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
    skipped?: boolean;
    message?: string;
    error?: string;
  };

  if (!res.ok) {
    return {
      sent: false,
      message: data.error || `Failed to send email (HTTP ${res.status}).`
    };
  }

  if (data.sent) {
    return { sent: true, message: `Property Pack sent to ${lead.email}` };
  }

  return {
    sent: false,
    message: data.message || data.error || 'Resend API key is not configured on Vercel yet.'
  };
}

export interface UpdateLeadInput {
  full_name: string;
  email: string;
  phone: string;
  interest_level: InterestLevel;
  notes: string;
}

/**
 * Updates an existing open house lead's contact details in Supabase and local storage.
 */
export async function updateOpenHouseLead(
  lead: OpenHouseLead,
  updates: UpdateLeadInput
): Promise<{ updatedLead: OpenHouseLead; savedToCloud: boolean; error: string | null }> {
  const updatedLead: OpenHouseLead = {
    ...lead,
    full_name: updates.full_name.trim(),
    email: updates.email.trim(),
    phone: updates.phone.trim(),
    interest_level: updates.interest_level,
    notes: updates.notes.trim()
  };

  let savedToCloud = false;
  let cloudError: string | null = null;
  const client = getSupabaseClient();

  if (client) {
    try {
      const { error } = await client
        .from('open_house_leads')
        .update({
          full_name: updatedLead.full_name,
          email: updatedLead.email,
          phone: updatedLead.phone || null,
          interest_level: updatedLead.interest_level,
          notes: updatedLead.notes || null
        })
        .eq('id', lead.id);

      if (!error) {
        savedToCloud = true;
      } else {
        cloudError = error.message;
        console.warn('Supabase open_house_leads update warning:', error.message);
      }
    } catch (err: unknown) {
      cloudError = err instanceof Error ? err.message : String(err);
    }
  }

  saveLocalLead(lead.property_id, updatedLead);

  return {
    updatedLead,
    savedToCloud,
    error: cloudError
  };
}

