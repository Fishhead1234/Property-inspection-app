import React, { useState, useMemo } from 'react';
import type { InspectionReport, InspectionType } from '../types/inspection';
import { formatBytes } from '../utils/imageCompressor';
import {
  PROPERTY_TEMPLATES,
  formatBedroomLabel
} from '../services/storageService';
import type { User } from '@supabase/supabase-js';
import {
  Plus,
  Home,
  Calendar,
  Building,
  Camera,
  Eye,
  Download,
  Trash2,
  Copy,
  Sparkles,
  Search,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Cloud,
  RefreshCw,
  Database,
  Lock,
  QrCode,
  LayoutTemplate,
  ArrowUpDown,
  BedDouble,
  Tag,
  Clock,
  X
} from 'lucide-react';

type SortOption =
  | 'date_desc'
  | 'date_asc'
  | 'name_asc'
  | 'name_desc'
  | 'sale_first'
  | 'lease_first';

type ListingFilter = 'all' | 'sale' | 'lease';

interface PropertyGroup {
  key: string;
  address: string;
  bedrooms: number;
  isForSale: boolean;
  isVacant: boolean;
  isForLease: boolean;
  latestUpdatedAt: string;
  latestCreatedAt: string;
  latestReport: InspectionReport;
  inspections: InspectionReport[];
  totalPhotos: number;
  totalBytes: number;
  flaggedCount: number;
}

interface Props {
  reports: InspectionReport[];
  currentUser?: User | null;
  onOpenAuth?: () => void;
  onSyncCloud?: () => void;
  isSyncing?: boolean;
  onStartNew: () => void;
  onStartNewOpenHome?: () => void;
  onStartFromTemplate: (options: {
    bedrooms: number;
    propertyAddress: string;
    inspectionType: InspectionType;
    isForSale: boolean;
    isVacant: boolean;
  }) => void;
  onAddInspectionForProperty: (baseReport: InspectionReport) => void;
  onOpenReport: (report: InspectionReport) => void;
  onDeleteReport: (id: string) => void;
  onDuplicateReport: (report: InspectionReport) => void;
  onPreviewReport: (report: InspectionReport) => void;
  onDownloadReport: (report: InspectionReport) => void;
}

function getTypeBadgeLabel(type: InspectionType): string {
  switch (type) {
    case 'move-in':
      return 'Move-In';
    case 'move-out':
      return 'Move-Out';
    case 'routine':
      return 'Routine';
    case 'open-home':
      return 'Open Home';
    default:
      return 'Pre-Purchase';
  }
}

export const DashboardView: React.FC<Props> = ({
  reports,
  currentUser,
  onOpenAuth,
  onSyncCloud,
  isSyncing,
  onStartNew,
  onStartNewOpenHome,
  onStartFromTemplate,
  onAddInspectionForProperty,
  onOpenReport,
  onDeleteReport,
  onDuplicateReport,
  onPreviewReport,
  onDownloadReport
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('date_desc');
  const [listingFilter, setListingFilter] = useState<ListingFilter>('all');

  // Load Template Modal state
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [selectedTemplateBeds, setSelectedTemplateBeds] = useState<number>(3);
  const [templateAddress, setTemplateAddress] = useState('');
  const [templateType, setTemplateType] = useState<InspectionType>('routine');
  const [templateForSale, setTemplateForSale] = useState(false);
  const [templateVacant, setTemplateVacant] = useState(false);

  // Group inspections by normalized property address
  const propertyGroups = useMemo<PropertyGroup[]>(() => {
    const map = new Map<string, InspectionReport[]>();

    for (const r of reports) {
      const normalized = (r.propertyAddress || '').trim().toLowerCase();
      const key = normalized || `unnamed_${r.id}`;
      const list = map.get(key) || [];
      list.push(r);
      map.set(key, list);
    }

    const groups: PropertyGroup[] = [];
    map.forEach((groupReports, key) => {
      // Sort timeline newest inspection date / createdAt first
      const sortedTimeline = [...groupReports].sort((a, b) => {
        const dA = new Date(a.inspectionDate || a.createdAt).getTime();
        const dB = new Date(b.inspectionDate || b.createdAt).getTime();
        if (dB !== dA) return dB - dA;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      const latest = sortedTimeline[0];
      const totalPhotos = sortedTimeline.reduce(
        (acc, r) =>
          acc +
          r.areas.reduce(
            (pAcc, a) =>
              pAcc +
              (a.photos?.length || 0) +
              (a.items?.filter((it) => Boolean(it.photo)).length || 0),
            0
          ),
        0
      );
      const totalBytes = sortedTimeline.reduce(
        (acc, r) =>
          acc +
          r.areas.reduce(
            (pAcc, a) =>
              pAcc +
              (a.photos?.reduce((s, p) => s + p.compressedSize, 0) || 0) +
              (a.items?.reduce((s, it) => s + (it.photo?.compressedSize || 0), 0) || 0),
            0
          ),
        0
      );
      const flaggedCount = latest.areas.reduce(
        (acc, a) =>
          acc +
          a.items.filter((i) => i.condition === 'damaged' || i.condition === 'fair').length,
        0
      );

      const groupIsForSale = sortedTimeline.some((r) => Boolean(r.isForSale));
      const groupIsVacant =
        Boolean(latest.isVacant) ||
        latest.inspectionType === 'move-out' ||
        latest.reportType === 'move_out';

      groups.push({
        key,
        address: latest.propertyAddress || 'Untitled Property',
        bedrooms: latest.bedrooms ?? 2,
        isForSale: groupIsForSale,
        isVacant: groupIsVacant,
        isForLease: !groupIsForSale && groupIsVacant,
        latestUpdatedAt: latest.updatedAt,
        latestCreatedAt: latest.createdAt,
        latestReport: latest,
        inspections: sortedTimeline,
        totalPhotos,
        totalBytes,
        flaggedCount
      });
    });

    return groups;
  }, [reports]);

  // Filter & Sort property groups
  const filteredAndSortedGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = propertyGroups.filter((group) => {
      if (listingFilter === 'sale' && !group.isForSale) return false;
      if (listingFilter === 'lease' && !group.isForLease) return false;

      if (!q) return true;
      if (group.address.toLowerCase().includes(q)) return true;
      return group.inspections.some(
        (r) =>
          (r.tenantName || '').toLowerCase().includes(q) ||
          (r.inspectorName || '').toLowerCase().includes(q) ||
          (r.inspectionType || '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'date_asc':
          return (
            new Date(a.latestCreatedAt).getTime() - new Date(b.latestCreatedAt).getTime()
          );
        case 'name_asc':
          return a.address.localeCompare(b.address, undefined, { numeric: true });
        case 'name_desc':
          return b.address.localeCompare(a.address, undefined, { numeric: true });
        case 'sale_first': {
          const diff = Number(b.isForSale) - Number(a.isForSale);
          if (diff !== 0) return diff;
          return (
            new Date(b.latestCreatedAt).getTime() - new Date(a.latestCreatedAt).getTime()
          );
        }
        case 'lease_first': {
          const diff = Number(b.isForLease) - Number(a.isForLease);
          if (diff !== 0) return diff;
          return (
            new Date(b.latestCreatedAt).getTime() - new Date(a.latestCreatedAt).getTime()
          );
        }
        case 'date_desc':
        default:
          return (
            new Date(b.latestCreatedAt).getTime() - new Date(a.latestCreatedAt).getTime()
          );
      }
    });
  }, [propertyGroups, searchQuery, sortBy, listingFilter]);

  const totalPhotos = reports.reduce(
    (acc, r) =>
      acc +
      r.areas.reduce(
        (pAcc, a) =>
          pAcc +
          (a.photos?.length || 0) +
          (a.items?.filter((it) => Boolean(it.photo)).length || 0),
        0
      ),
    0
  );
  const saleCount = propertyGroups.filter((g) => g.isForSale).length;
  const leaseCount = propertyGroups.filter((g) => g.isForLease).length;

  const handleTemplateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStartFromTemplate({
      bedrooms: selectedTemplateBeds,
      propertyAddress: templateAddress.trim(),
      inspectionType: templateType,
      isForSale: templateForSale,
      isVacant: templateVacant
    });
    setShowTemplateModal(false);
    setTemplateAddress('');
    setTemplateForSale(false);
    setTemplateVacant(false);
  };

  return (
    <div className="dashboard-container">
      {/* ==========================================================================
          Hero Action Section
          ========================================================================== */}
      <section className="dashboard-hero-card">
        <div className="hero-content">
          <div className="hero-badge">
            <Sparkles size={14} className="text-accent" />
            <span>Mobile Property Inspections &amp; Certified A4 Reports</span>
          </div>
          <h1 className="hero-title">Property Inspection Manager</h1>
          <p className="hero-subtitle">
            Conduct on-site room-by-room condition checks, track inspection timelines per property,
            and export certified A4 PDF reports in seconds.
          </p>

          {/* Prominent High-Visibility Call to Action */}
          <div className="hero-actions-group">
            <button
              type="button"
              onClick={onStartNew}
              className="btn-hero-primary"
              id="btn-hero-start-new"
            >
              <Plus size={22} className="stroke-[2.5]" />
              <span>Start New Inspection</span>
            </button>

            {onStartNewOpenHome && (
              <button
                type="button"
                onClick={onStartNewOpenHome}
                className="btn-hero-secondary"
                id="btn-hero-start-open-home"
              >
                <QrCode size={18} className="text-sky-400" />
                <span>New Open Home</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="btn-hero-secondary"
              id="btn-hero-load-template"
            >
              <LayoutTemplate size={17} className="text-amber-400" />
              <span>Load Template</span>
            </button>
          </div>

          {/* High-Visibility Cloud Sync & Database Banner */}
          <div className="dashboard-cloud-banner">
            <div className="cloud-banner-left">
              <div className="cloud-banner-icon-box">
                <Cloud size={24} className={currentUser ? 'text-emerald-400' : 'text-sky-400'} />
              </div>
              <div>
                <div className="cloud-banner-title-row">
                  <span className="cloud-banner-title">
                    {currentUser ? 'Cloud Team Sync Active' : 'Multi-Device Cloud Database'}
                  </span>
                  {currentUser ? (
                    <span className="cloud-badge-connected">
                      <span className="cloud-pulse-dot" /> Connected
                    </span>
                  ) : (
                    <span className="cloud-badge-local">Local Mode</span>
                  )}
                </div>
                <p className="cloud-banner-desc">
                  {currentUser
                    ? `Signed in as ${currentUser.email} • Inspections sync in real-time across your team`
                    : 'Connect your free Supabase database to sync all inspections across your phone, tablet, and team.'}
                </p>
              </div>
            </div>

            <div className="cloud-banner-actions">
              {currentUser && onSyncCloud && (
                <button
                  type="button"
                  onClick={onSyncCloud}
                  disabled={isSyncing}
                  className="btn-cloud-sync"
                  title="Sync with cloud now"
                >
                  <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Cloud'}</span>
                </button>
              )}
              {onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="btn-cloud-connect"
                  id="btn-open-cloud-setup"
                >
                  <Database size={15} />
                  <span>{currentUser ? 'Account & Settings' : 'Connect Cloud Database'}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Global Quick Stats */}
        {reports.length > 0 && (
          <div className="hero-stats-grid">
            <div className="hero-stat-box">
              <span className="hero-stat-value">{propertyGroups.length}</span>
              <span className="hero-stat-label">Properties</span>
            </div>
            <div className="hero-stat-box">
              <span className="hero-stat-value">{reports.length}</span>
              <span className="hero-stat-label">Inspections</span>
            </div>
            <div className="hero-stat-box">
              <span className="hero-stat-value">{totalPhotos}</span>
              <span className="hero-stat-label">Evidence Photos</span>
            </div>
          </div>
        )}
      </section>

      {/* ==========================================================================
          Properties List Section (Grouped by Property with Timeline)
          ========================================================================== */}
      {reports.length === 0 ? (
        /* Empty State */
        <section className="dashboard-empty-card">
          <div className="empty-icon-bubble">
            <Building size={42} className="text-accent" />
          </div>
          <h2 className="empty-title">No Properties in the System Yet</h2>
          <p className="empty-desc">
            Start a new inspection or pick a ready-made property template from Studio Apartment up to
            a 6-Bedroom House.
          </p>

          <div className="empty-actions">
            <button
              type="button"
              onClick={onStartNew}
              className="btn-hero-primary empty-pulse-btn"
            >
              <Plus size={22} className="stroke-[2.5]" />
              <span>Start New Inspection</span>
            </button>

            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="btn-secondary btn-sm flex-center gap-xs mt-sm text-xs"
            >
              <LayoutTemplate size={14} className="text-amber-400" />
              <span>Or Load Property Template (Studio – 6 Bed)</span>
            </button>
          </div>
        </section>
      ) : (
        /* Grouped Properties Grid */
        <section className="properties-section">
          <div className="section-header-row">
            <div>
              <h2 className="section-title">
                Properties ({filteredAndSortedGroups.length} of {propertyGroups.length})
              </h2>
              <p className="section-subtitle">
                Grouped by property address with full inspection timelines
              </p>
            </div>

            <div className="flex items-center gap-xs flex-wrap">
              <button
                type="button"
                onClick={() => setShowTemplateModal(true)}
                className="btn-secondary btn-sm flex-center gap-xs"
              >
                <LayoutTemplate size={15} />
                <span>Load Template</span>
              </button>
              <button
                type="button"
                onClick={onStartNew}
                className="btn-primary btn-sm flex-center gap-xs"
              >
                <Plus size={16} />
                <span>New Property</span>
              </button>
            </div>
          </div>

          {/* Search, Listing Filter & Sort Controls */}
          <div className="dashboard-controls-bar">
            <div className="search-filter-box flex-1 min-w-[220px] mb-0">
              <Search size={16} className="text-muted search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by address, tenant, inspector, or type..."
                className="search-input"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="clear-search-btn"
                >
                  ✕
                </button>
              )}
            </div>

            <div className="listing-filter-pills">
              <button
                type="button"
                onClick={() => setListingFilter('all')}
                className={`lead-filter-pill ${listingFilter === 'all' ? 'active' : ''}`}
              >
                All ({propertyGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setListingFilter('sale')}
                className={`lead-filter-pill ${listingFilter === 'sale' ? 'active' : ''}`}
              >
                For Sale ({saleCount})
              </button>
              <button
                type="button"
                onClick={() => setListingFilter('lease')}
                className={`lead-filter-pill ${listingFilter === 'lease' ? 'active' : ''}`}
              >
                For Lease ({leaseCount})
              </button>
            </div>

            <div className="sort-select-wrap">
              <ArrowUpDown size={14} className="text-muted shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="sort-select"
                aria-label="Sort properties"
              >
                <option value="date_desc">Sort: Newest Created</option>
                <option value="date_asc">Sort: Oldest Created</option>
                <option value="name_asc">Sort: Name (A → Z)</option>
                <option value="name_desc">Sort: Name (Z → A)</option>
                <option value="sale_first">Sort: For Sale First</option>
                <option value="lease_first">Sort: For Lease First</option>
              </select>
            </div>
          </div>

          {/* Grouped Property Cards */}
          <div className="property-cards-grid">
            {filteredAndSortedGroups.map((group) => (
              <div key={group.key} className="property-card property-group-card">
                {/* Property Header */}
                <div className="property-card-header">
                  <div className="property-address-group">
                    <div className="property-avatar">
                      <Home size={18} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="property-address">{group.address}</h3>
                      <div className="property-subtext flex items-center flex-wrap gap-xs mt-1">
                        <span className="meta-chip-inline">
                          <BedDouble size={11} />
                          <span>{formatBedroomLabel(group.bedrooms)}</span>
                        </span>
                        <span className="meta-chip-inline">
                          <Clock size={11} />
                          <span>
                            {group.inspections.length}{' '}
                            {group.inspections.length === 1 ? 'Inspection' : 'Inspections'}
                          </span>
                        </span>
                        <span className="meta-chip-inline">
                          <Camera size={11} />
                          <span>
                            {group.totalPhotos} Photos
                            {group.totalBytes > 0 ? ` (${formatBytes(group.totalBytes)})` : ''}
                          </span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* For Sale / For Lease (only when Vacant) Badge */}
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {group.isForSale ? (
                      <span className="listing-status-badge for-sale">
                        <Tag size={10} />
                        <span>For Sale</span>
                      </span>
                    ) : group.isForLease ? (
                      <span className="listing-status-badge for-lease">
                        <Tag size={10} />
                        <span>For Lease</span>
                      </span>
                    ) : null}
                    {group.flaggedCount > 0 ? (
                      <span className="meta-chip warning">
                        <AlertTriangle size={11} />
                        <span>{group.flaggedCount} Flagged</span>
                      </span>
                    ) : (
                      <span className="meta-chip clean">
                        <CheckCircle2 size={11} />
                        <span>All Clear</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Inspection Timeline for this Property */}
                <div className="property-timeline-box">
                  <div className="flex-between mb-xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
                      Inspection Timeline
                    </span>
                    <button
                      type="button"
                      onClick={() => onAddInspectionForProperty(group.latestReport)}
                      className="btn-link text-xs flex-center gap-2xs font-semibold"
                      title={`Add another inspection to ${group.address}`}
                    >
                      <Plus size={12} />
                      <span>New Inspection</span>
                    </button>
                  </div>

                  <div className="timeline-list">
                    {group.inspections.map((item) => {
                      const itemPhotos = item.areas.reduce(
                        (acc, a) =>
                          acc +
                          (a.photos?.length || 0) +
                          (a.items?.filter((it) => Boolean(it.photo)).length || 0),
                        0
                      );

                      return (
                        <div key={item.id} className="timeline-entry">
                          <div className="timeline-entry-main" onClick={() => onOpenReport(item)}>
                            <div className="flex items-center gap-xs flex-wrap">
                              <span className={`badge-type-pill ${item.inspectionType}`}>
                                {getTypeBadgeLabel(item.inspectionType)}
                              </span>
                              <span className="text-xs font-semibold text-slate-200 flex items-center gap-1">
                                <Calendar size={11} className="text-muted" />
                                {item.inspectionDate}
                              </span>
                              {item.isLocked && (
                                <span className="locked-pill-badge" title="Dual-party signed & locked">
                                  <Lock size={9} /> Locked
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-muted mt-0.5">
                              {itemPhotos} photos
                              {item.tenantName ? ` • Tenant: ${item.tenantName}` : ''}
                            </div>
                          </div>

                          <div className="timeline-entry-actions">
                            <button
                              type="button"
                              onClick={() => onOpenReport(item)}
                              className="btn-primary btn-xs flex-center gap-2xs"
                              title="Open / Edit inspection"
                            >
                              <span>Open</span>
                              <ArrowRight size={11} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onPreviewReport(item)}
                              className="btn-icon-subtle"
                              title="Preview A4 PDF"
                            >
                              <Eye size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDownloadReport(item)}
                              className="btn-icon-subtle"
                              title="Download A4 PDF"
                            >
                              <Download size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateReport(item)}
                              className="btn-icon-subtle"
                              title="Copy / Duplicate inspection"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteReport(item.id)}
                              className="btn-icon-subtle text-muted hover:text-danger"
                              title="Delete inspection"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ==========================================================================
          Load Property Template Modal (Studio Apartment -> 6-Bedroom House)
          ========================================================================== */}
      {showTemplateModal && (
        <div className="modal-backdrop" onClick={() => setShowTemplateModal(false)}>
          <div
            className="modal-container modal-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="flex items-center gap-sm">
                <div className="icon-badge-accent">
                  <LayoutTemplate size={18} />
                </div>
                <div>
                  <h3 className="modal-title">Load Property Template</h3>
                  <p className="modal-subtitle">
                    Choose a layout from Studio Apartment to 6-Bedroom House
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="btn-icon-circle"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTemplateSubmit} className="template-modal-form">
              <div className="template-modal-body space-y-md">
                {/* Template Size Cards Grid */}
                <div>
                  <label className="input-label mb-xs">1. Select Property Size Template</label>
                  <div className="template-cards-grid">
                    {PROPERTY_TEMPLATES.map((tmpl) => (
                      <button
                        key={tmpl.bedrooms}
                        type="button"
                        onClick={() => setSelectedTemplateBeds(tmpl.bedrooms)}
                        className={`template-choice-card ${
                          selectedTemplateBeds === tmpl.bedrooms ? 'active' : ''
                        }`}
                      >
                        <div className="flex-between mb-1">
                          <span className="font-bold text-sm text-white">{tmpl.shortLabel}</span>
                          <span className="text-[11px] text-sky-400 font-semibold">
                            {tmpl.rooms.length} rooms
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-200 text-left">
                          {tmpl.label}
                        </div>
                        <p className="text-[11px] text-muted text-left mt-1 leading-snug">
                          {tmpl.description}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Property Address & Type */}
                <div className="form-grid-2">
                  <div>
                    <label className="input-label">2. Property Address *</label>
                    <input
                      type="text"
                      required
                      value={templateAddress}
                      onChange={(e) => setTemplateAddress(e.target.value)}
                      placeholder="e.g. 24 Queen Street, Auckland"
                    />
                  </div>
                  <div>
                    <label className="input-label">3. Inspection Type</label>
                    <select
                      value={templateType}
                      onChange={(e) => {
                        const nextType = e.target.value as InspectionType;
                        setTemplateType(nextType);
                        if (nextType === 'move-out') setTemplateVacant(true);
                        else if (nextType === 'move-in') setTemplateVacant(false);
                      }}
                    >
                      <option value="routine">Routine Periodic Inspection</option>
                      <option value="move-in">Move-in Condition Report</option>
                      <option value="move-out">Move-out / Bond Inspection</option>
                      <option value="pre-purchase">Pre-Purchase Condition Check</option>
                      <option value="open-home">Open Home / Visitor Sign-In</option>
                    </select>
                  </div>
                </div>

                {/* For Sale & Vacant (For Lease) Checkboxes */}
                <div className="form-grid-2">
                  <label className="for-sale-checkbox-row">
                    <input
                      type="checkbox"
                      checked={templateForSale}
                      onChange={(e) => setTemplateForSale(e.target.checked)}
                    />
                    <span>
                      <strong>For Sale Property</strong>
                    </span>
                  </label>

                  <label className="for-sale-checkbox-row">
                    <input
                      type="checkbox"
                      checked={templateVacant}
                      onChange={(e) => setTemplateVacant(e.target.checked)}
                    />
                    <span>
                      <strong>Vacant</strong> (shows &ldquo;For Lease&rdquo;)
                    </span>
                  </label>
                </div>
              </div>

              <div className="template-modal-footer">
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(false)}
                  className="btn-secondary btn-sm"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary btn-sm flex-center gap-xs">
                  <LayoutTemplate size={14} />
                  <span>Create From Template</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
