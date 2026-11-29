import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import type { InspectionReport, PropertyPackFile } from '../types/inspection';
import {
  fetchLeadsForProperty,
  exportLeadsToCsv,
  uploadPropertyPackFileToR2,
  sendPropertyPackToLead,
  updateOpenHouseLead,
  reportToPublicPreview,
  INTEREST_LEVELS,
  type OpenHouseLead,
  type InterestLevel
} from '../services/openHouseService';
import { formatBytes } from '../utils/imageCompressor';
import { OpenHouseVisitorPage } from './OpenHouseVisitorPage';
import {
  QrCode,
  Download,
  Printer,
  Copy,
  Check,
  Tablet,
  ExternalLink,
  UploadCloud,
  RefreshCw,
  FileSpreadsheet,
  Users,
  Mail,
  Phone,
  Loader2,
  Link2,
  FileText,
  Trash2,
  Save,
  Send,
  Pencil,
  X
} from 'lucide-react';

interface Props {
  report: InspectionReport;
  onUpdatePropertyPackUrl: (url: string) => void;
  onUpdatePropertyPackFiles: (files: PropertyPackFile[]) => void;
  onSaveAndClose?: () => void;
}

export const OpenHouseTab: React.FC<Props> = ({
  report,
  onUpdatePropertyPackUrl,
  onUpdatePropertyPackFiles,
  onSaveAndClose
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [isKioskOpen, setIsKioskOpen] = useState(false);
  const [isUploadingPack, setIsUploadingPack] = useState(false);
  const [leads, setLeads] = useState<OpenHouseLead[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(false);
  const [leadsNotice, setLeadsNotice] = useState<string | null>(null);
  const [filterLevel, setFilterLevel] = useState<'All' | InterestLevel>('All');
  const [sendingPackLeadId, setSendingPackLeadId] = useState<string | null>(null);
  const [sentPackLeadIds, setSentPackLeadIds] = useState<Record<string, boolean>>({});
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    full_name: string;
    email: string;
    phone: string;
    interest_level: InterestLevel;
    notes: string;
  }>({
    full_name: '',
    email: '',
    phone: '',
    interest_level: 'Pre-approved',
    notes: ''
  });
  const [isSavingLead, setIsSavingLead] = useState(false);
  const packFileInputRef = useRef<HTMLInputElement>(null);

  const visitorUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/open-house/${encodeURIComponent(report.id)}`
      : `/open-house/${encodeURIComponent(report.id)}`;

  // Generate high-res QR code PNG data URL
  useEffect(() => {
    QRCode.toDataURL(visitorUrl, {
      width: 512,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF'
      }
    })
      .then((url) => setQrDataUrl(url))
      .catch((err) => console.error('QR code generation failed:', err));
  }, [visitorUrl]);

  const loadLeads = useCallback(async () => {
    setIsLoadingLeads(true);
    const { leads: fetched, error } = await fetchLeadsForProperty(report.id);
    setLeads(fetched);
    setLeadsNotice(error);
    setIsLoadingLeads(false);
  }, [report.id]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(visitorUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      alert(`Copy this visitor link:\n${visitorUrl}`);
    }
  };

  const handleDownloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    const cleanAddr = (report.propertyAddress || 'Property').replace(/[^a-zA-Z0-9]/g, '_');
    a.href = qrDataUrl;
    a.download = `OpenHouse_QR_${cleanAddr}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrintQrPoster = () => {
    if (!qrDataUrl) return;
    const win = window.open('', '_blank', 'width=800,height=950');
    if (!win) return;
    const addr = (report.propertyAddress || 'Open House').replace(/</g, '&lt;');
    const company = (report.inspectorCompany || 'InspectNow').replace(/</g, '&lt;');
    const agent = (report.inspectorName || '').replace(/</g, '&lt;');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>Open House QR Poster - ${addr}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; text-align: center; padding: 48px 32px; color: #0f172a; }
            .badge { display: inline-block; background: #0284c7; color: #fff; padding: 6px 16px; border-radius: 999px; font-weight: 800; letter-spacing: 0.08em; font-size: 13px; }
            h1 { font-size: 32px; margin: 18px 0 8px; }
            p.sub { font-size: 18px; color: #475569; margin: 0 0 28px; }
            .qr-frame { display: inline-block; padding: 24px; border: 3px solid #0f172a; border-radius: 20px; background: #fff; }
            .qr-frame img { width: 320px; height: 320px; display: block; }
            .cta { font-size: 20px; font-weight: 700; margin-top: 24px; }
            .footer { margin-top: 32px; font-size: 14px; color: #64748b; }
          </style>
        </head>
        <body>
          <div class="badge">OPEN HOUSE SIGN-IN</div>
          <h1>${addr}</h1>
          <p class="sub">Scan to sign in &amp; instantly unlock the Property Pack</p>
          <div class="qr-frame">
            <img src="${qrDataUrl}" alt="Open House QR Code" />
          </div>
          <div class="cta">Floor Plans • Disclosures • Instant Download</div>
          <div class="footer">${agent}${agent && company ? ' • ' : ''}${company}</div>
          <script>window.onload = () => { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  const handlePackFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const filesToUpload = Array.from(fileList);
    if (e.target) e.target.value = '';

    setIsUploadingPack(true);
    try {
      const uploaded: PropertyPackFile[] = [];
      for (const file of filesToUpload) {
        const saved = await uploadPropertyPackFileToR2(file, report.id);
        uploaded.push(saved);
      }
      const nextFiles = [...(report.propertyPackFiles || []), ...uploaded];
      onUpdatePropertyPackFiles(nextFiles);
      if (!report.propertyPackUrl && uploaded[0]?.url) {
        onUpdatePropertyPackUrl(uploaded[0].url);
      }
    } catch (err) {
      console.error('Property Pack upload failed:', err);
      const msg = err instanceof Error ? err.message : 'Please try again.';
      alert(`Could not upload Property Pack file(s): ${msg}`);
    } finally {
      setIsUploadingPack(false);
    }
  };

  const handleDeletePackFile = (fileId: string) => {
    const existing = report.propertyPackFiles || [];
    const target = existing.find((f) => f.id === fileId);
    const remaining = existing.filter((f) => f.id !== fileId);
    onUpdatePropertyPackFiles(remaining);
    if (target && report.propertyPackUrl === target.url) {
      onUpdatePropertyPackUrl(remaining[0]?.url || '');
    }
  };

  const handleSendEmailToLead = (lead: OpenHouseLead) => {
    const addr = report.propertyAddress || 'our Open House property';
    const subject = encodeURIComponent(`Following up on ${addr}`);
    const body = encodeURIComponent(
      `Hi ${lead.full_name},\n\nThank you for visiting ${addr} today! Please let me know if you have any questions or would like to arrange a private viewing.\n\nBest regards,\n${report.inspectorName || 'Property Agent'}\n${report.inspectorCompany || ''}`
    );
    window.location.href = `mailto:${encodeURIComponent(lead.email)}?subject=${subject}&body=${body}`;
  };

  const handleSendPackToLead = async (lead: OpenHouseLead) => {
    if (sendingPackLeadId) return;
    setSendingPackLeadId(lead.id);
    try {
      const result = await sendPropertyPackToLead(report, lead);
      if (result.sent) {
        setSentPackLeadIds((prev) => ({ ...prev, [lead.id]: true }));
        setTimeout(() => {
          setSentPackLeadIds((prev) => ({ ...prev, [lead.id]: false }));
        }, 4000);
      } else {
        alert(result.message);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Please try again.';
      alert(`Could not send Property Pack: ${msg}`);
    } finally {
      setSendingPackLeadId(null);
    }
  };

  const startEditingLead = (lead: OpenHouseLead) => {
    setEditingLeadId(lead.id);
    setEditDraft({
      full_name: lead.full_name,
      email: lead.email,
      phone: lead.phone || '',
      interest_level: lead.interest_level,
      notes: lead.notes || ''
    });
  };

  const cancelEditingLead = () => {
    setEditingLeadId(null);
  };

  const handleSaveEditedLead = async (e: React.FormEvent, lead: OpenHouseLead) => {
    e.preventDefault();
    if (!editDraft.full_name.trim() || !editDraft.email.trim()) {
      alert('Full Name and Email are required.');
      return;
    }

    setIsSavingLead(true);
    try {
      const { updatedLead, error } = await updateOpenHouseLead(lead, editDraft);
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updatedLead : l)));
      setEditingLeadId(null);
      if (error) {
        setLeadsNotice(
          `Saved locally, but cloud update returned: ${error}. Re-run supabase-migration-open-house.sql to enable cloud updates.`
        );
      }
    } finally {
      setIsSavingLead(false);
    }
  };

  const filteredLeads =
    filterLevel === 'All'
      ? leads
      : leads.filter((l) => l.interest_level === filterLevel);

  const countByLevel = (level: InterestLevel) =>
    leads.filter((l) => l.interest_level === level).length;

  return (
    <div className="space-y-md">
      {/* 1. Property Pack Link & Upload */}
      <div className="content-card">
        <div className="card-title-group">
          <div>
            <h2 className="card-title flex-center gap-xs">
              <Link2 size={18} className="text-accent" />
              <span>Instant Property Pack Link</span>
            </h2>
            <p className="card-subtitle">
              Paste a Google Drive / Dropbox / R2 link or upload a PDF floor plan &amp; disclosures pack.
              Visitors unlock it immediately upon signing in.
            </p>
          </div>
        </div>

        <input
          ref={packFileInputRef}
          type="file"
          accept=".pdf,.doc,.docx,.zip,image/*"
          multiple
          onChange={handlePackFileUpload}
          className="hidden"
        />

        <div className="flex flex-wrap gap-xs items-center mt-sm">
          <input
            type="url"
            value={report.propertyPackUrl || ''}
            onChange={(e) => onUpdatePropertyPackUrl(e.target.value)}
            placeholder="Paste Google Drive / Dropbox / R2 link or upload files →"
            className="flex-1 min-w-[220px]"
          />

          <button
            type="button"
            disabled={isUploadingPack}
            onClick={() => packFileInputRef.current?.click()}
            className="btn-primary btn-sm flex-center gap-xs"
          >
            {isUploadingPack ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                <span>Uploading...</span>
              </>
            ) : (
              <>
                <UploadCloud size={14} />
                <span>Upload Property Files</span>
              </>
            )}
          </button>

          {report.propertyPackUrl && (
            <a
              href={report.propertyPackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary btn-sm flex-center gap-xs"
            >
              <ExternalLink size={14} />
              <span>Test Link</span>
            </a>
          )}
        </div>

        {/* Uploaded Property Pack Files List */}
        {report.propertyPackFiles && report.propertyPackFiles.length > 0 && (
          <div className="mt-md space-y-xs">
            <p className="text-xs font-bold uppercase tracking-wider text-muted">
              Uploaded Property Files ({report.propertyPackFiles.length}) — Sent &amp; Unlocked for Visitors
            </p>
            {report.propertyPackFiles.map((file) => (
              <div key={file.id} className="pack-file-row">
                <div className="flex items-center gap-xs min-w-0">
                  <FileText size={15} className="text-sky-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{file.name}</div>
                    <div className="text-[11px] text-muted">{formatBytes(file.size)}</div>
                  </div>
                </div>
                <div className="flex items-center gap-xs shrink-0">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary btn-sm flex-center gap-2xs text-xs"
                  >
                    <ExternalLink size={12} />
                    <span>Open</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => handleDeletePackFile(file.id)}
                    className="btn-icon-subtle text-muted hover:text-danger"
                    title="Remove file"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. QR Code Poster & iPad Kiosk Mode */}
      <div className="content-card">
        <div className="open-house-qr-grid">
          <div className="qr-preview-box">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="Open House Sign-In QR Code" className="qr-preview-img" />
            ) : (
              <div className="qr-preview-placeholder">
                <QrCode size={48} className="text-muted" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-xs mb-2xs">
              <QrCode size={18} className="text-accent" />
              <h2 className="card-title">Open House QR Sign-In &amp; Kiosk</h2>
            </div>
            <p className="card-subtitle mb-sm">
              Print this QR code for the front door or run full-screen iPad Kiosk Mode at the entry table.
              Each sign-in unlocks the Property Pack and emails it via Resend.
            </p>

            <div className="visitor-url-pill mb-md">
              <span className="truncate">{visitorUrl}</span>
              <button
                type="button"
                onClick={handleCopyLink}
                className="btn-link text-xs flex-center gap-2xs shrink-0"
              >
                {copiedLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                <span>{copiedLink ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-xs">
              <button
                type="button"
                onClick={() => setIsKioskOpen(true)}
                className="btn-primary btn-sm flex-center gap-xs"
              >
                <Tablet size={15} />
                <span>Launch iPad Kiosk Mode</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadQr}
                disabled={!qrDataUrl}
                className="btn-secondary btn-sm flex-center gap-xs"
              >
                <Download size={14} />
                <span>Download QR</span>
              </button>

              <button
                type="button"
                onClick={handlePrintQrPoster}
                disabled={!qrDataUrl}
                className="btn-secondary btn-sm flex-center gap-xs"
              >
                <Printer size={14} />
                <span>Print QR Poster</span>
              </button>

              <a
                href={visitorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary btn-sm flex-center gap-xs"
              >
                <ExternalLink size={14} />
                <span>Preview Visitor Page</span>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Live Lead Feed + Interest Filter + 1-Tap Export CSV */}
      <div className="content-card">
        <div className="flex-between flex-wrap gap-sm mb-md">
          <div>
            <h2 className="card-title flex-center gap-xs">
              <Users size={18} className="text-accent" />
              <span>Live Open House Leads ({leads.length})</span>
            </h2>
            <p className="card-subtitle">
              Visitors who signed in via QR or iPad Kiosk, filterable by buying stage
            </p>
          </div>

          <div className="flex items-center gap-xs">
            <button
              type="button"
              onClick={loadLeads}
              disabled={isLoadingLeads}
              className="btn-secondary btn-sm flex-center gap-xs"
            >
              <RefreshCw size={13} className={isLoadingLeads ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => exportLeadsToCsv(filteredLeads, report.propertyAddress)}
              disabled={filteredLeads.length === 0}
              className="btn-primary btn-sm flex-center gap-xs"
            >
              <FileSpreadsheet size={14} />
              <span>Export CSV ({filteredLeads.length})</span>
            </button>
          </div>
        </div>

        {/* Interest Level Filter Pills */}
        <div className="lead-filter-row mb-md">
          <button
            type="button"
            onClick={() => setFilterLevel('All')}
            className={`lead-filter-pill ${filterLevel === 'All' ? 'active' : ''}`}
          >
            All ({leads.length})
          </button>
          {INTEREST_LEVELS.map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setFilterLevel(level)}
              className={`lead-filter-pill ${filterLevel === level ? 'active' : ''}`}
            >
              {level} ({countByLevel(level)})
            </button>
          ))}
        </div>

        {leadsNotice && (
          <p className="text-xs text-amber-300 mb-sm">
            Cloud leads note: {leadsNotice} (Make sure you ran supabase-migration-open-house.sql and
            are signed in to view cloud leads.)
          </p>
        )}

        {filteredLeads.length === 0 ? (
          <div className="empty-photos-box">
            <Users size={26} className="text-muted mb-xs" />
            <p className="text-xs text-muted">
              {leads.length === 0
                ? 'No open house visitors have signed in yet. Share the QR code or launch Kiosk Mode!'
                : `No leads matching "${filterLevel}".`}
            </p>
          </div>
        ) : (
          <div className="lead-feed-list">
            {filteredLeads.map((lead) => {
              const isEditingThis = editingLeadId === lead.id;

              if (isEditingThis) {
                return (
                  <form
                    key={lead.id}
                    onSubmit={(e) => handleSaveEditedLead(e, lead)}
                    className="lead-card lead-card-editing"
                  >
                    <div className="flex-between mb-sm">
                      <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                        Edit Visitor Details
                      </span>
                      <button
                        type="button"
                        onClick={cancelEditingLead}
                        className="btn-icon-subtle text-muted"
                        title="Cancel editing"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="form-grid-2 mb-xs">
                      <div>
                        <label className="input-label">Full Name *</label>
                        <input
                          type="text"
                          required
                          value={editDraft.full_name}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, full_name: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="input-label">Email *</label>
                        <input
                          type="email"
                          required
                          value={editDraft.email}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, email: e.target.value })
                          }
                        />
                      </div>
                    </div>

                    <div className="form-grid-2 mb-xs">
                      <div>
                        <label className="input-label">Phone</label>
                        <input
                          type="tel"
                          value={editDraft.phone}
                          onChange={(e) =>
                            setEditDraft({ ...editDraft, phone: e.target.value })
                          }
                        />
                      </div>
                      <div>
                        <label className="input-label">Interest Level</label>
                        <select
                          value={editDraft.interest_level}
                          onChange={(e) =>
                            setEditDraft({
                              ...editDraft,
                              interest_level: e.target.value as InterestLevel
                            })
                          }
                        >
                          {INTEREST_LEVELS.map((lvl) => (
                            <option key={lvl} value={lvl}>
                              {lvl}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="mb-sm">
                      <label className="input-label">Notes</label>
                      <input
                        type="text"
                        value={editDraft.notes}
                        onChange={(e) =>
                          setEditDraft({ ...editDraft, notes: e.target.value })
                        }
                        placeholder="Optional visitor notes..."
                      />
                    </div>

                    <div className="flex justify-end gap-xs">
                      <button
                        type="button"
                        onClick={cancelEditingLead}
                        className="btn-secondary btn-sm"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingLead}
                        className="btn-primary btn-sm flex-center gap-xs"
                      >
                        {isSavingLead ? (
                          <>
                            <Loader2 size={13} className="animate-spin" />
                            <span>Saving...</span>
                          </>
                        ) : (
                          <>
                            <Save size={13} />
                            <span>Save Details</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                );
              }

              return (
                <div key={lead.id} className="lead-card">
                  <div className="lead-card-top">
                    <div>
                      <h4 className="text-sm font-bold text-white">{lead.full_name}</h4>
                      <div className="lead-contact-row">
                        <a href={`mailto:${lead.email}`} className="lead-contact-link">
                          <Mail size={12} /> {lead.email}
                        </a>
                        {lead.phone && (
                          <a href={`tel:${lead.phone}`} className="lead-contact-link">
                            <Phone size={12} /> {lead.phone}
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <span
                        className={`lead-interest-badge ${
                          lead.interest_level === 'Pre-approved'
                            ? 'hot'
                            : lead.interest_level === 'Needs Agent'
                            ? 'warm'
                            : 'cool'
                        }`}
                      >
                        {lead.interest_level}
                      </span>
                      <div className="text-[11px] text-muted mt-1">
                        {new Date(lead.created_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  </div>

                  {lead.notes && (
                    <p className="lead-notes-text">&ldquo;{lead.notes}&rdquo;</p>
                  )}

                  <div className="lead-actions-row">
                    <button
                      type="button"
                      onClick={() => startEditingLead(lead)}
                      className="btn-secondary btn-sm flex-center gap-xs"
                      title="Edit client details"
                    >
                      <Pencil size={13} />
                      <span>Edit</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSendEmailToLead(lead)}
                      className="btn-secondary btn-sm flex-center gap-xs"
                      title={`Compose email to ${lead.email}`}
                    >
                      <Mail size={13} />
                      <span>Send Email</span>
                    </button>

                    <button
                      type="button"
                      disabled={sendingPackLeadId === lead.id}
                      onClick={() => handleSendPackToLead(lead)}
                      className="btn-primary btn-sm flex-center gap-xs"
                      title={`Email Property Pack to ${lead.email}`}
                    >
                      {sendingPackLeadId === lead.id ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Sending Pack...</span>
                        </>
                      ) : sentPackLeadIds[lead.id] ? (
                        <>
                          <Check size={13} className="text-emerald-300" />
                          <span>Pack Sent!</span>
                        </>
                      ) : (
                        <>
                          <Send size={13} />
                          <span>Send Property Pack</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Save & Close Footer */}
      {onSaveAndClose && (
        <div className="flex justify-end mt-md">
          <button
            type="button"
            onClick={onSaveAndClose}
            className="btn-primary flex-center gap-xs"
          >
            <Save size={15} />
            <span>Save &amp; Close Property</span>
          </button>
        </div>
      )}

      {/* Full-Screen iPad Kiosk Mode Overlay */}
      {isKioskOpen && (
        <OpenHouseVisitorPage
          propertyId={report.id}
          initialProperty={reportToPublicPreview(report)}
          kioskMode={true}
          onExitKiosk={() => setIsKioskOpen(false)}
          onLeadSubmitted={(newLead) => {
            setLeads((prev) => [newLead, ...prev.filter((l) => l.id !== newLead.id)]);
          }}
        />
      )}
    </div>
  );
};

export default OpenHouseTab;

