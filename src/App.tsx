import React, { useState, useEffect, useCallback, useRef } from 'react';
import { toReportType, type InspectionReport, type InspectionArea, type InspectionType } from './types/inspection';
import {
  createDefaultNewReport,
  createReportFromTemplate,
  buildAreasForBedrooms,
  PROPERTY_TEMPLATES,
  saveReport,
  getAllReports,
  deleteReport
} from './services/storageService';
import { downloadA4PDF, shareOrDownloadA4PDF } from './services/pdfGenerator';
import { formatBytes } from './utils/imageCompressor';
import { compressAndUploadMultiplePhotos, compressAndUploadPhoto, uploadSignatureToR2 } from './services/photoUploadService';
import { AreaSection } from './components/AreaSection';
import { SignaturePad } from './components/SignaturePad';
import { PDFPreviewModal } from './components/PDFPreviewModal';
import { DashboardView } from './components/DashboardView';
import { MultiShotCameraModal } from './components/MultiShotCameraModal';
import { AuthModal } from './components/AuthModal';
import { OpenHouseTab } from './components/OpenHouseTab';
import { OpenHouseVisitorPage } from './components/OpenHouseVisitorPage';
import type { User } from '@supabase/supabase-js';
import { subscribeToAuthChanges, getCurrentUser } from './services/authService';
import { syncReportToCloud, fetchReportsFromCloud, deleteReportFromCloud } from './services/cloudSyncService';
import { isSupabaseConfigured } from './services/supabaseClient';
import {
  Home,
  CheckSquare,
  Camera,
  PenTool,
  Download,
  Eye,
  Plus,
  Sparkles,
  Key,
  ShieldCheck,
  CheckCircle2,
  Calendar,
  Building,
  ArrowLeft,
  ChevronRight,
  FolderOpen,
  Image as ImageIcon,
  UploadCloud,
  Cloud,
  Lock,
  Unlock,
  Link2,
  Share2,
  Columns2,
  QrCode,
  Save,
  Trash2,
  RefreshCw
} from 'lucide-react';

function getOpenHousePropertyIdFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/open-house\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export const App: React.FC = () => {
  const openHousePropertyId = getOpenHousePropertyIdFromPath();
  if (openHousePropertyId) {
    return <OpenHouseVisitorPage propertyId={openHousePropertyId} />;
  }
  return <InspectNowWorkspace />;
};

const InspectNowWorkspace: React.FC = () => {
  const [currentView, setCurrentView] = useState<'dashboard' | 'editor'>('dashboard');
  const [savedReports, setSavedReports] = useState<InspectionReport[]>([]);
  const [report, setReport] = useState<InspectionReport>(createDefaultNewReport);
  const [activeTab, setActiveTab] = useState<'details' | 'areas' | 'photos' | 'signatures' | 'open-house'>('details');
  const [previewTarget, setPreviewTarget] = useState<InspectionReport | null>(null);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [saveStatus, setSaveStatus] = useState<string>('Saved locally');
  const [newAreaName, setNewAreaName] = useState('');
  const [showAddAreaModal, setShowAddAreaModal] = useState(false);

  // Quick Photo Hub state in Tab 3
  const [hubTargetAreaId, setHubTargetAreaId] = useState<string>('');
  const [hubIsCompressing, setHubIsCompressing] = useState(false);
  const [hubProgress, setHubProgress] = useState<{ current: number; total: number } | null>(null);
  const [hubIsDragging, setHubIsDragging] = useState(false);
  const [showHubMultiShot, setShowHubMultiShot] = useState(false);
  const hubCameraInputRef = useRef<HTMLInputElement>(null);
  const hubFileInputRef = useRef<HTMLInputElement>(null);
  const hubFolderInputRef = useRef<HTMLInputElement>(null);
  const hubReplaceInputRef = useRef<HTMLInputElement>(null);
  const [hubReplaceTarget, setHubReplaceTarget] = useState<{ areaId: string; photoId: string } | null>(null);

  // Load all reports from IndexedDB
  const loadReports = useCallback(async () => {
    try {
      const list = await getAllReports();
      const sorted = [...list].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
      setSavedReports(sorted);
      return sorted;
    } catch (err) {
      console.error('Error loading reports from IndexedDB:', err);
      return [];
    }
  }, []);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const isSyncingCloudRef = useRef(false);
  const lastAuthUserIdRef = useRef<string | null>(null);

  // Sync all reports from cloud (uses delta sync to avoid re-downloading unchanged reports)
  const handleSyncCloud = useCallback(async () => {
    if (isSyncingCloudRef.current) return;
    isSyncingCloudRef.current = true;
    setIsSyncingCloud(true);
    try {
      const { reports: cloudReports, error } = await fetchReportsFromCloud();
      if (!error && cloudReports.length > 0) {
        await loadReports();
      }
    } catch (err) {
      console.warn('Sync error:', err);
    } finally {
      isSyncingCloudRef.current = false;
      setIsSyncingCloud(false);
    }
  }, [loadReports]);

  // Listen to auth state changes and initial session
  useEffect(() => {
    getCurrentUser().then((user) => {
      lastAuthUserIdRef.current = user?.id ?? null;
      setCurrentUser(user);
    });

    if (isSupabaseConfigured()) {
      handleSyncCloud();
    }

    const unsubscribe = subscribeToAuthChanges((user, _session, event) => {
      const nextUserId = user?.id ?? null;
      const prevUserId = lastAuthUserIdRef.current;
      lastAuthUserIdRef.current = nextUserId;
      setCurrentUser(user);

      // Only re-sync on an actual new sign-in (never on INITIAL_SESSION or hourly TOKEN_REFRESHED)
      if (event === 'SIGNED_IN' && nextUserId && nextUserId !== prevUserId && isSupabaseConfigured()) {
        handleSyncCloud();
      }
    });

    return () => unsubscribe();
  }, [handleSyncCloud]);

  // Auto-save whenever active report changes (ONLY once propertyAddress is filled in)
  useEffect(() => {
    if (currentView !== 'editor' || !report || !report.id) return;

    if (!report.propertyAddress || !report.propertyAddress.trim()) {
      setSaveStatus('Enter address to save');
      return;
    }

    const timer = setTimeout(() => {
      saveReport(report)
        .then(() => {
          setSaveStatus(
            isSupabaseConfigured()
              ? `Cloud & Local Saved • ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : `Saved locally • ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
          );
          getAllReports().then((list) => {
            const sorted = [...list].sort(
              (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
            );
            setSavedReports(sorted);
          });
          if (isSupabaseConfigured()) {
            syncReportToCloud(report, currentUser).catch((err) => console.warn('Cloud sync error:', err));
          }
        })
        .catch((err) => console.error('Auto-save error:', err));
    }, 600);

    return () => clearTimeout(timer);
  }, [report, currentView, currentUser]);

  const handleStartNew = async () => {
    const fresh = createDefaultNewReport();
    // Do not save yet until propertyAddress is entered
    setReport(fresh);
    setSaveStatus('Enter address to save');
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleStartNewOpenHome = async () => {
    const fresh = createReportFromTemplate({
      bedrooms: 3,
      inspectionType: 'open-home',
      isForSale: true
    });
    // Do not save yet until propertyAddress is entered
    setReport(fresh);
    setSaveStatus('Enter address to save');
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleStartFromTemplate = async (options: {
    bedrooms: number;
    propertyAddress: string;
    inspectionType: InspectionType;
    isForSale: boolean;
    isVacant: boolean;
  }) => {
    const fresh = createReportFromTemplate(options);
    if (fresh.propertyAddress.trim()) {
      await saveReport(fresh);
      if (isSupabaseConfigured()) {
        syncReportToCloud(fresh, currentUser).catch(() => {});
      }
      await loadReports();
    } else {
      setSaveStatus('Enter address to save');
    }
    setReport(fresh);
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleAddInspectionForProperty = async (baseReport: InspectionReport) => {
    const fresh = createReportFromTemplate({
      bedrooms: baseReport.bedrooms ?? 2,
      inspectionType: 'routine',
      isForSale: Boolean(baseReport.isForSale),
      isVacant: Boolean(baseReport.isVacant),
      propertyAddress: baseReport.propertyAddress,
      tenantName: baseReport.tenantName,
      landlordName: baseReport.landlordName,
      inspectorName: baseReport.inspectorName,
      inspectorCompany: baseReport.inspectorCompany,
      inspectorEmail: baseReport.inspectorEmail,
      inspectorPhone: baseReport.inspectorPhone
    });
    if (fresh.propertyAddress.trim()) {
      await saveReport(fresh);
      if (isSupabaseConfigured()) {
        syncReportToCloud(fresh, currentUser).catch(() => {});
      }
      await loadReports();
    }
    setReport(fresh);
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleOpenReport = (selected: InspectionReport) => {
    setReport(selected);
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleDeleteReport = async (id: string) => {
    if (confirm('Are you sure you want to delete this inspection report? This cannot be undone.')) {
      await deleteReport(id);
      if (isSupabaseConfigured()) {
        deleteReportFromCloud(id).catch(() => {});
      }
      const remaining = savedReports.filter((r) => r.id !== id);
      setSavedReports(remaining);
      if (report.id === id) {
        if (remaining.length > 0) {
          setReport(remaining[0]);
        } else {
          setReport(createDefaultNewReport());
        }
      }
    }
  };

  const handleDuplicateReport = async (original: InspectionReport) => {
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const duplicated: InspectionReport = {
      ...original,
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      propertyAddress: original.propertyAddress ? `${original.propertyAddress} (Copy)` : 'Copy of Property',
      inspectionDate: dateStr,
      isLocked: false,
      signedAt: null,
      landlordSignatureUrl: null,
      tenantSignatureUrl: null,
      signatures: {
        inspector: {
          name: original.inspectorName || 'Inspector',
          signatureData: '',
          date: dateStr
        }
      },
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    await saveReport(duplicated);
    if (isSupabaseConfigured()) {
      syncReportToCloud(duplicated, currentUser).catch(() => {});
    }
    await loadReports();
    setReport(duplicated);
    setActiveTab('details');
    setCurrentView('editor');
  };

  const handleUnlockReport = () => {
    setReport((prev) => ({
      ...prev,
      isLocked: false
    }));
  };

  const handleLockReport = () => {
    setReport((prev) => ({
      ...prev,
      isLocked: true,
      signedAt: new Date().toISOString()
    }));
  };

  const handlePreviewReport = (target: InspectionReport) => {
    setPreviewTarget(target);
    setShowPreviewModal(true);
  };

  const findLinkedMoveIn = useCallback(
    (target: InspectionReport): InspectionReport | null => {
      if (!target.linkedMoveInId) return null;
      return savedReports.find((r) => r.id === target.linkedMoveInId) || null;
    },
    [savedReports]
  );

  const isLocked = Boolean(report.isLocked);
  const linkedMoveInReport = findLinkedMoveIn(report);

  const availableMoveInReports = savedReports
    .filter(
      (r) =>
        r.id !== report.id &&
        (r.inspectionType === 'move-in' || r.reportType === 'move_in')
    )
    .sort((a, b) => {
      const addr = (report.propertyAddress || '').trim().toLowerCase();
      if (!addr) return 0;
      const aMatch = (a.propertyAddress || '').trim().toLowerCase() === addr ? 1 : 0;
      const bMatch = (b.propertyAddress || '').trim().toLowerCase() === addr ? 1 : 0;
      return bMatch - aMatch;
    });

  const handleLinkMoveIn = (moveInId: string) => {
    if (isLocked) return;
    if (!moveInId) {
      setReport({ ...report, linkedMoveInId: null });
      return;
    }

    const source = savedReports.find((r) => r.id === moveInId);
    if (!source) {
      setReport({ ...report, linkedMoveInId: moveInId });
      return;
    }

    // Check if the current Move-Out report has any photos or edits yet; if clean, mirror rooms & items 1:1
    const hasAnyPhotos = report.areas.some(
      (a) => (a.photos?.length || 0) > 0 || a.items.some((i) => Boolean(i.photo))
    );

    const alignedAreas: InspectionArea[] = !hasAnyPhotos
      ? source.areas.map((srcArea) => ({
          id: 'area_mo_' + srcArea.id,
          name: srcArea.name,
          overallCondition: 'clean',
          notes: '',
          items: srcArea.items.map((srcItem) => ({
            id: 'item_mo_' + srcItem.id,
            name: srcItem.name,
            condition: 'clean',
            comment: ''
          })),
          photos: []
        }))
      : report.areas;

    setReport({
      ...report,
      linkedMoveInId: source.id,
      propertyAddress: report.propertyAddress || source.propertyAddress,
      tenantName: report.tenantName || source.tenantName,
      landlordName: report.landlordName || source.landlordName,
      areas: alignedAreas
    });
  };

  const handleDualPartySignature = async (role: 'landlord' | 'tenant', rawSignatureData: string) => {
    if (isLocked) return;

    const uploadedUrl = rawSignatureData
      ? await uploadSignatureToR2(rawSignatureData, report.id, role)
      : '';

    setReport((prev) => {
      if (prev.isLocked) return prev;

      const nextLandlordUrl =
        role === 'landlord'
          ? uploadedUrl || null
          : prev.landlordSignatureUrl || prev.signatures?.inspector?.signatureData || null;
      const nextTenantUrl =
        role === 'tenant'
          ? uploadedUrl || null
          : prev.tenantSignatureUrl || prev.signatures?.tenant?.signatureData || null;

      const bothSigned = Boolean(nextLandlordUrl && nextTenantUrl);
      const lockTimestamp = bothSigned ? new Date().toISOString() : prev.signedAt || null;

      const nextReport: InspectionReport = {
        ...prev,
        landlordSignatureUrl: nextLandlordUrl,
        tenantSignatureUrl: nextTenantUrl,
        signedAt: lockTimestamp,
        isLocked: bothSigned,
        signatures: {
          ...prev.signatures,
          ...(role === 'landlord'
            ? {
                inspector: {
                  name: prev.inspectorName || prev.landlordName || 'Landlord / Agent',
                  signatureData: uploadedUrl,
                  date: prev.inspectionDate
                }
              }
            : {
                tenant: {
                  name: prev.tenantName || 'Tenant',
                  signatureData: uploadedUrl,
                  date: prev.inspectionDate
                }
              })
        }
      };

      return nextReport;
    });
  };

  const handleDownloadReport = async (target: InspectionReport) => {
    setIsExporting(true);
    try {
      await downloadA4PDF(target, findLinkedMoveIn(target));
    } catch (err) {
      console.error('Failed to download PDF:', err);
      alert('Error generating A4 PDF. Please check your photos and try again.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleShareOrDownloadReport = async (target: InspectionReport) => {
    setIsExporting(true);
    try {
      await shareOrDownloadA4PDF(target, findLinkedMoveIn(target));
    } catch (err) {
      console.error('Failed to share/download PDF:', err);
      alert('Error generating A4 PDF. Please check your photos and try again.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleBackToDashboard = async () => {
    if (report && report.id) {
      if (!report.propertyAddress || !report.propertyAddress.trim()) {
        const leaveWithoutSaving = confirm(
          'Property Address is required to save this property. Leave without saving this draft?'
        );
        if (!leaveWithoutSaving) {
          setActiveTab('details');
          return;
        }
      } else {
        await saveReport(report);
        if (isSupabaseConfigured()) {
          await syncReportToCloud(report, currentUser).catch(() => {});
        }
      }
    }
    await loadReports();
    setCurrentView('dashboard');
  };

  const currentUploadTargetId = hubTargetAreaId || (report.areas[0]?.id ?? '');

  const handleHubFiles = async (fileList: File[], overrideTargetId?: string) => {
    if (isLocked) return;
    const chosenAreaId = overrideTargetId || currentUploadTargetId;
    if (!chosenAreaId) {
      alert('Please select a room to add photos to.');
      return;
    }

    const imageFiles = fileList.filter(
      (file) =>
        file.type.startsWith('image/') ||
        /\.(jpe?g|png|webp|avif|bmp|gif|heic|heif)$/i.test(file.name)
    );

    if (imageFiles.length === 0) {
      alert('No valid image files found in the selection. Please select JPG, PNG, WEBP, or HEIC photos.');
      return;
    }

    setHubIsCompressing(true);
    setHubProgress({ current: 0, total: imageFiles.length });

    try {
      const uploaded = await compressAndUploadMultiplePhotos(
        imageFiles,
        (curr, total) => {
          setHubProgress({ current: curr, total });
        },
        { reportId: report.id }
      );

      const updatedAreas = report.areas.map((a) =>
        a.id === chosenAreaId ? { ...a, photos: [...(a.photos || []), ...uploaded] } : a
      );
      setReport({ ...report, areas: updatedAreas });
    } catch (err) {
      console.error('Hub photo compression/upload error:', err);
      const msg = err instanceof Error ? err.message : 'Please check file format and try again.';
      alert(`Error uploading photos to Cloudflare R2: ${msg}`);
    } finally {
      setHubIsCompressing(false);
      setHubProgress(null);
      if (hubFileInputRef.current) hubFileInputRef.current.value = '';
      if (hubCameraInputRef.current) hubCameraInputRef.current.value = '';
      if (hubFolderInputRef.current) hubFolderInputRef.current.value = '';
    }
  };

  const handleHubDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setHubIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      await handleHubFiles(Array.from(files));
    }
  };

  const handleHubMultiShotSave = async (dataUrls: string[]) => {
    try {
      const files = await Promise.all(
        dataUrls.map(async (dataUrl, idx) => {
          const res = await fetch(dataUrl);
          const blob = await res.blob();
          return new File([blob], `hub_shot_${Date.now()}_${idx + 1}.jpg`, { type: 'image/jpeg' });
        })
      );
      await handleHubFiles(files);
    } catch (err) {
      console.error('Error saving multi-shot photos from hub:', err);
    }
  };

  const handleHubDeletePhoto = (areaId: string, photoId: string) => {
    if (isLocked) return;
    if (!confirm('Delete this inspection photo?')) return;
    const updatedAreas = report.areas.map((a) =>
      a.id === areaId ? { ...a, photos: (a.photos || []).filter((p) => p.id !== photoId) } : a
    );
    setReport({ ...report, areas: updatedAreas });
  };

  const handleHubUpdatePhotoCaption = (areaId: string, photoId: string, caption: string) => {
    if (isLocked) return;
    const updatedAreas = report.areas.map((a) =>
      a.id === areaId
        ? {
            ...a,
            photos: (a.photos || []).map((p) => (p.id === photoId ? { ...p, caption } : p))
          }
        : a
    );
    setReport({ ...report, areas: updatedAreas });
  };

  const triggerHubReplacePhoto = (areaId: string, photoId: string) => {
    if (isLocked || hubIsCompressing) return;
    setHubReplaceTarget({ areaId, photoId });
    hubReplaceInputRef.current?.click();
  };

  const handleHubReplaceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = hubReplaceTarget;
    if (e.target) e.target.value = '';
    if (!file || !target || isLocked) {
      setHubReplaceTarget(null);
      return;
    }

    setHubIsCompressing(true);
    setHubProgress({ current: 0, total: 1 });
    try {
      const replacement = await compressAndUploadPhoto(file, { reportId: report.id });
      setHubProgress({ current: 1, total: 1 });
      const updatedAreas = report.areas.map((a) =>
        a.id === target.areaId
          ? {
              ...a,
              photos: (a.photos || []).map((p) =>
                p.id === target.photoId
                  ? { ...replacement, id: p.id, caption: p.caption }
                  : p
              )
            }
          : a
      );
      setReport({ ...report, areas: updatedAreas });
    } catch (err) {
      console.error('Hub photo replacement error:', err);
      const msg = err instanceof Error ? err.message : 'Please try again.';
      alert(`Error replacing photo: ${msg}`);
    } finally {
      setHubIsCompressing(false);
      setHubProgress(null);
      setHubReplaceTarget(null);
    }
  };

  const handleUpdateArea = (updatedArea: InspectionArea) => {
    const updatedAreas = report.areas.map((a) => (a.id === updatedArea.id ? updatedArea : a));
    setReport({ ...report, areas: updatedAreas });
  };

  const handleDeleteArea = (areaId: string) => {
    if (confirm('Are you sure you want to delete this room and all its checks/photos?')) {
      const updatedAreas = report.areas.filter((a) => a.id !== areaId);
      setReport({ ...report, areas: updatedAreas });
    }
  };

  const handleAddArea = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAreaName.trim()) return;

    const newArea: InspectionArea = {
      id: 'custom_area_' + Date.now(),
      name: newAreaName.trim(),
      overallCondition: 'clean',
      notes: '',
      items: [
        { id: 'item_' + Date.now() + '_1', name: 'Walls & Skirting', condition: 'clean', comment: '' },
        { id: 'item_' + Date.now() + '_2', name: 'Doors & Windows', condition: 'clean', comment: '' },
        { id: 'item_' + Date.now() + '_3', name: 'Flooring', condition: 'clean', comment: '' },
        { id: 'item_' + Date.now() + '_4', name: 'Lighting & Power', condition: 'clean', comment: '' }
      ],
      photos: []
    };

    setReport({ ...report, areas: [...report.areas, newArea] });
    setNewAreaName('');
    setShowAddAreaModal(false);
  };

  // Metrics for active report in editor (includes both room-level and item-level photos)
  const totalPhotos = report.areas.reduce(
    (acc, a) =>
      acc + (a.photos?.length || 0) + (a.items?.filter((i) => Boolean(i.photo)).length || 0),
    0
  );
  const totalOriginalBytes = report.areas.reduce(
    (acc, a) =>
      acc +
      (a.photos?.reduce((pAcc, p) => pAcc + p.originalSize, 0) || 0) +
      (a.items?.reduce((iAcc, i) => iAcc + (i.photo?.originalSize || 0), 0) || 0),
    0
  );
  const totalCompressedBytes = report.areas.reduce(
    (acc, a) =>
      acc +
      (a.photos?.reduce((pAcc, p) => pAcc + p.compressedSize, 0) || 0) +
      (a.items?.reduce((iAcc, i) => iAcc + (i.photo?.compressedSize || 0), 0) || 0),
    0
  );
  const totalSavings =
    totalOriginalBytes > 0
      ? Math.round(((totalOriginalBytes - totalCompressedBytes) / totalOriginalBytes) * 100)
      : 0;

  const totalChecks = report.areas.reduce((acc, a) => acc + a.items.length, 0);
  const cleanChecks = report.areas.reduce(
    (acc, a) => acc + a.items.filter((i) => i.condition === 'clean').length,
    0
  );
  const flaggedChecks = report.areas.reduce(
    (acc, a) => acc + a.items.filter((i) => i.condition === 'damaged' || i.condition === 'fair').length,
    0
  );

  return (
    <div className="min-h-screen bg-main text-primary">
      {/* ==========================================================================
          Top Sticky Header
          ========================================================================== */}
      <header className="app-header">
        <div className="app-header-content">
          {currentView === 'dashboard' ? (
            /* Dashboard Header */
            <>
              <div className="app-brand" style={{ cursor: 'pointer' }} onClick={() => setCurrentView('dashboard')}>
                <div className="app-logo-box">
                  <Home size={22} />
                </div>
                <div>
                  <h1 className="app-title">InspectNow</h1>
                  <p className="app-subtitle hidden sm:block">Mobile Property Inspection &amp; Report Generator</p>
                </div>
              </div>

              <div className="app-actions">
                <button
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="btn-header-cloud"
                  id="btn-header-cloud-sync"
                  title="Cloud Account & Database Settings"
                >
                  <Cloud size={16} className={currentUser ? 'text-emerald-400' : 'text-sky-400'} />
                  <span className="hidden sm:inline">
                    {currentUser ? currentUser.email?.split('@')[0] : 'Connect Cloud'}
                  </span>
                  {currentUser ? (
                    <span className="cloud-pulse-dot" />
                  ) : (
                    <span className="cloud-header-badge">Sync</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleStartNew}
                  className="btn-header-new"
                  title="Start a new property inspection"
                >
                  <Plus size={16} className="stroke-[2.5]" />
                  <span className="hidden sm:inline">Start New Inspection</span>
                  <span className="sm:hidden">New</span>
                </button>
              </div>
            </>
          ) : (
            /* Editor Header */
            <>
              <div className="flex items-center gap-xs min-w-0">
                <button
                  type="button"
                  onClick={handleBackToDashboard}
                  className="btn-back-dashboard shrink-0"
                  title="Return to Properties Dashboard"
                >
                  <ArrowLeft size={15} />
                  <span className="hidden sm:inline">All Properties ({savedReports.length})</span>
                  <span className="sm:hidden">Back</span>
                </button>

                <div className="hidden md:flex items-center gap-xs text-xs text-muted truncate">
                  <ChevronRight size={14} className="shrink-0" />
                  <span className="font-semibold text-slate-200 truncate max-w-[200px]">
                    {report.propertyAddress || 'Untitled Property'}
                  </span>
                </div>
              </div>

              <div className="app-actions shrink-0">
                {/* Cloud sync button */}
                <button
                  type="button"
                  onClick={() => setShowAuthModal(true)}
                  className="btn-header-cloud"
                  title="Cloud Account & Sync"
                >
                  <Cloud size={14} className={currentUser ? 'text-emerald-400' : 'text-sky-400'} />
                  <span className="hidden sm:inline">
                    {currentUser ? currentUser.email?.split('@')[0] : 'Cloud'}
                  </span>
                  {currentUser ? (
                    <span className="cloud-pulse-dot" />
                  ) : (
                    <span className="cloud-header-badge">Sync</span>
                  )}
                </button>

                {/* Auto-save indicator */}
                <div className="hidden md:flex items-center gap-xs text-xs text-muted mr-xs">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{saveStatus}</span>
                </div>

                <button
                  type="button"
                  onClick={handleStartNew}
                  className="btn-header-new hidden sm:inline-flex"
                  title="Start a new inspection"
                >
                  <Plus size={15} className="stroke-[2.5]" />
                  <span>New</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPreviewTarget(report);
                    setShowPreviewModal(true);
                  }}
                  className="btn-secondary btn-sm flex-center gap-xs hidden md:inline-flex"
                  title="Preview A4 document"
                >
                  <Eye size={14} />
                  <span>Preview</span>
                </button>

                <button
                  type="button"
                  onClick={handleBackToDashboard}
                  className="btn-secondary btn-sm flex-center gap-xs hidden sm:inline-flex"
                  title="Save and close this inspection"
                >
                  <Save size={14} />
                  <span>Save &amp; Close</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadReport(report)}
                  disabled={isExporting}
                  className="btn-primary btn-sm flex-center gap-xs hidden md:inline-flex"
                  title="Export A4 PDF directly"
                >
                  <Download size={14} />
                  <span>{isExporting ? 'Generating...' : 'Export A4 PDF'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* ==========================================================================
          Main Shell Container
          ========================================================================== */}
      <main className="app-wrapper">
        {currentView === 'dashboard' ? (
          /* ==========================================================================
             LANDING PAGE / DASHBOARD VIEW
             ========================================================================== */
          <DashboardView
            reports={savedReports}
            currentUser={currentUser}
            onOpenAuth={() => setShowAuthModal(true)}
            onSyncCloud={handleSyncCloud}
            isSyncing={isSyncingCloud}
            onStartNew={handleStartNew}
            onStartNewOpenHome={handleStartNewOpenHome}
            onStartFromTemplate={handleStartFromTemplate}
            onAddInspectionForProperty={handleAddInspectionForProperty}
            onOpenReport={handleOpenReport}
            onDeleteReport={handleDeleteReport}
            onDuplicateReport={handleDuplicateReport}
            onPreviewReport={handlePreviewReport}
            onDownloadReport={handleDownloadReport}
          />
        ) : (
          /* ==========================================================================
             INSPECTION EDITOR VIEW
             ========================================================================== */
          <div>
            {/* Locked & Timestamped Condition Locker Banner */}
            {isLocked && (
              <div className="locked-banner">
                <div className="locked-banner-left">
                  <Lock size={18} className="text-emerald-400 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-emerald-300 uppercase tracking-wider">
                      Condition Locker Sealed • Read-Only
                    </div>
                    <p className="text-xs text-slate-200">
                      Signed by both Landlord/Agent and Tenant
                      {report.signedAt ? ` at ${new Date(report.signedAt).toUTCString()}` : ''}.
                      Unlock anytime if you need to edit photos, details, or signatures.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-xs flex-wrap">
                  <button
                    type="button"
                    onClick={handleUnlockReport}
                    className="btn-secondary btn-sm flex-center gap-xs"
                    title="Unlock this inspection to make edits or re-sign"
                  >
                    <Unlock size={13} />
                    <span>Unlock to Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleShareOrDownloadReport(report)}
                    disabled={isExporting}
                    className="btn-primary btn-sm flex-center gap-xs"
                  >
                    <Share2 size={13} />
                    <span>{isExporting ? 'Preparing...' : 'Share / Download PDF'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Breadcrumb & Property Title Quick Bar */}
            <div className="editor-top-bar mb-md">
              <div className="flex-between flex-wrap gap-xs">
                <div className="flex items-center gap-xs">
                  <span className={`badge-type-pill ${report.inspectionType}`}>
                    {report.inspectionType.toUpperCase()}
                  </span>
                  <h2 className="text-sm sm:text-base font-bold text-white truncate max-w-sm sm:max-w-lg">
                    {report.propertyAddress || 'Untitled Property (Enter Address in Details)'}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={handleBackToDashboard}
                  className="text-xs text-muted hover:text-accent flex items-center gap-1 transition-colors"
                >
                  <ArrowLeft size={13} />
                  <span>Back to Properties List</span>
                </button>
              </div>
            </div>

            {/* Navigation Tabs Bar */}
            <nav className="nav-tabs-bar" aria-label="Inspection Sections">
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className={`nav-tab-btn ${activeTab === 'details' ? 'active' : ''}`}
              >
                <Building size={15} />
                <span>1. Details</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('areas')}
                className={`nav-tab-btn ${activeTab === 'areas' ? 'active' : ''}`}
              >
                <CheckSquare size={15} />
                <span>2. Rooms ({report.areas.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('photos')}
                className={`nav-tab-btn ${activeTab === 'photos' ? 'active' : ''}`}
              >
                <Camera size={15} />
                <span>3. Photos ({totalPhotos})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('signatures')}
                className={`nav-tab-btn ${activeTab === 'signatures' ? 'active' : ''}`}
              >
                <PenTool size={15} />
                <span>4. Sign &amp; Close</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('open-house')}
                className={`nav-tab-btn ${activeTab === 'open-house' ? 'active' : ''}`}
              >
                <QrCode size={15} />
                <span>5. Open House</span>
              </button>
            </nav>

            {/* ==========================================================================
                TAB 1: PROPERTY & INSPECTION DETAILS
                ========================================================================== */}
            {activeTab === 'details' && (
              <div>
                <div className="content-card">
                  <div className="card-title-group">
                    <div>
                      <h2 className="card-title">Property &amp; Tenancy Details</h2>
                      <p className="card-subtitle">General information printed on Page 1 of the A4 report</p>
                    </div>
                    <div className="flex-center gap-xs text-xs text-muted">
                      <Calendar size={14} />
                      <span>{report.inspectionDate}</span>
                    </div>
                  </div>

                  <div className="form-grid-2 mb-md">
                    <div>
                      <label className="input-label">Property Address *</label>
                      <input
                        type="text"
                        disabled={isLocked}
                        value={report.propertyAddress}
                        onChange={(e) => setReport({ ...report, propertyAddress: e.target.value })}
                        placeholder="e.g. 142 Oceanview Parade, Apt 4B, Sydney"
                        required
                      />
                      {!report.propertyAddress.trim() && (
                        <p className="text-[11px] text-amber-400 mt-1">
                          Required — this property will not be saved until an address is entered.
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="input-label">Inspection Type</label>
                      <select
                        disabled={isLocked}
                        value={report.inspectionType}
                        onChange={(e) => {
                          const nextType = e.target.value as InspectionType;
                          setReport({
                            ...report,
                            inspectionType: nextType,
                            reportType: toReportType(nextType),
                            linkedMoveInId: nextType === 'move-out' ? report.linkedMoveInId : null,
                            isVacant:
                              nextType === 'move-out'
                                ? true
                                : nextType === 'move-in'
                                ? false
                                : report.isVacant
                          });
                        }}
                      >
                        <option value="move-in">Move-in Condition Report</option>
                        <option value="move-out">Move-out / Bond Inspection</option>
                        <option value="routine">Routine Periodic Inspection</option>
                        <option value="pre-purchase">Pre-Purchase Condition Check</option>
                        <option value="open-home">Open Home / Visitor Sign-In</option>
                      </select>
                    </div>
                  </div>

                  {/* Bedrooms Template Selector + For Sale Tick Box */}
                  <div className="form-grid-2 mb-md">
                    <div>
                      <label className="input-label">Number of Bedrooms (Room Template)</label>
                      <select
                        disabled={isLocked}
                        value={report.bedrooms ?? 2}
                        onChange={(e) => {
                          const nextBeds = Number(e.target.value);
                          const hasPhotos = report.areas.some(
                            (a) => (a.photos?.length || 0) > 0 || a.items.some((i) => Boolean(i.photo))
                          );
                          setReport({
                            ...report,
                            bedrooms: nextBeds,
                            areas: !hasPhotos ? buildAreasForBedrooms(nextBeds) : report.areas
                          });
                        }}
                      >
                        {PROPERTY_TEMPLATES.map((tmpl) => (
                          <option key={tmpl.bedrooms} value={tmpl.bedrooms}>
                            {tmpl.label} ({tmpl.rooms.length} rooms)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-end gap-xs flex-wrap">
                      <label className="for-sale-checkbox-row flex-1 min-w-[140px]">
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={Boolean(report.isForSale)}
                          onChange={(e) => setReport({ ...report, isForSale: e.target.checked })}
                        />
                        <span>
                          <strong>For Sale</strong>
                        </span>
                      </label>

                      <label className="for-sale-checkbox-row flex-1 min-w-[160px]">
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={Boolean(report.isVacant)}
                          onChange={(e) => setReport({ ...report, isVacant: e.target.checked })}
                        />
                        <span>
                          <strong>Vacant</strong> (For Lease)
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Open Home Quick Setup Banner */}
                  {report.inspectionType === 'open-home' && (
                    <div className="condition-locker-card">
                      <div className="flex-between flex-wrap gap-sm">
                        <div>
                          <div className="flex items-center gap-xs mb-2xs">
                            <QrCode size={16} className="text-sky-400" />
                            <h3 className="text-sm font-bold text-white">
                              Open Home Mode Active
                            </h3>
                          </div>
                          <p className="text-xs text-slate-300">
                            Upload property files (floor plans, LIM, disclosures), generate your QR
                            sign-in poster, or launch iPad Kiosk Mode in the Open House tab.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('open-house')}
                          className="btn-primary btn-sm flex-center gap-xs"
                        >
                          <QrCode size={14} />
                          <span>Setup Open House &amp; Files →</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Move-Out Condition Locker: Link Original Move-In Inspection */}
                  {report.inspectionType === 'move-out' && (
                    <div className="condition-locker-card">
                      <div className="flex-between flex-wrap gap-xs mb-xs">
                        <div className="flex items-center gap-xs">
                          <Link2 size={16} className="text-sky-400" />
                          <h3 className="text-sm font-bold text-white">
                            Move-In / Move-Out Photo Condition Locker
                          </h3>
                        </div>
                        {linkedMoveInReport && (
                          <span className="comparison-mode-pill">
                            <Columns2 size={11} /> Side-by-Side Comparison Active
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 mb-sm">
                        Select the original Move-In inspection for this property to display baseline
                        photos and notes side-by-side during your room-by-room Move-Out walkthrough.
                      </p>

                      {availableMoveInReports.length === 0 ? (
                        <p className="text-xs text-amber-300">
                          No Move-In inspections found yet. Create a Move-In inspection first to enable
                          side-by-side comparison.
                        </p>
                      ) : (
                        <select
                          disabled={isLocked}
                          value={report.linkedMoveInId || ''}
                          onChange={(e) => handleLinkMoveIn(e.target.value)}
                          className="hub-room-select w-full"
                        >
                          <option value="">-- Select Original Move-In Inspection --</option>
                          {availableMoveInReports.map((mi) => {
                            const miPhotoCount = mi.areas.reduce(
                              (acc, a) =>
                                acc +
                                (a.photos?.length || 0) +
                                a.items.filter((i) => Boolean(i.photo)).length,
                              0
                            );
                            return (
                              <option key={mi.id} value={mi.id}>
                                {mi.propertyAddress || 'Untitled Property'} • Move-In ({mi.inspectionDate}) • {miPhotoCount} photos
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>
                  )}

                  <div className="form-grid-3 mb-md">
                    <div>
                      <label className="input-label">Inspection Date</label>
                      <input
                        type="date"
                        value={report.inspectionDate}
                        onChange={(e) => setReport({ ...report, inspectionDate: e.target.value })}
                      />
                    </div>

                    <div>
                      <label className="input-label">Tenant / Client Name</label>
                      <input
                        type="text"
                        value={report.tenantName}
                        onChange={(e) => setReport({ ...report, tenantName: e.target.value })}
                        placeholder="e.g. Sarah & Liam Jenkins"
                      />
                    </div>

                    <div>
                      <label className="input-label">Landlord / Owner / Agency</label>
                      <input
                        type="text"
                        value={report.landlordName}
                        onChange={(e) => setReport({ ...report, landlordName: e.target.value })}
                        placeholder="e.g. Horizon Realty Trust"
                      />
                    </div>
                  </div>
                </div>

                {/* Inspector Profile */}
                <div className="content-card">
                  <div className="card-title-group">
                    <div>
                      <h2 className="card-title">Inspector &amp; Agency Credentials</h2>
                      <p className="card-subtitle">Official details for certified signature sign-off</p>
                    </div>
                    <ShieldCheck size={18} className="text-accent" />
                  </div>

                  <div className="form-grid-2 mb-md">
                    <div>
                      <label className="input-label">Inspector Name</label>
                      <input
                        type="text"
                        value={report.inspectorName}
                        onChange={(e) => setReport({ ...report, inspectorName: e.target.value })}
                        placeholder="e.g. Alex Mercer"
                      />
                    </div>

                    <div>
                      <label className="input-label">Agency / Inspection Company</label>
                      <input
                        type="text"
                        value={report.inspectorCompany}
                        onChange={(e) => setReport({ ...report, inspectorCompany: e.target.value })}
                        placeholder="e.g. Apex Property Management Ltd"
                      />
                    </div>
                  </div>

                  <div className="form-grid-2 mb-md">
                    <div>
                      <label className="input-label">Inspector Email</label>
                      <input
                        type="email"
                        value={report.inspectorEmail}
                        onChange={(e) => setReport({ ...report, inspectorEmail: e.target.value })}
                        placeholder="e.g. alex.mercer@apexpm.com"
                      />
                    </div>

                    <div>
                      <label className="input-label">Inspector Phone</label>
                      <input
                        type="tel"
                        value={report.inspectorPhone}
                        onChange={(e) => setReport({ ...report, inspectorPhone: e.target.value })}
                        placeholder="e.g. +1 (555) 234-8901"
                      />
                    </div>
                  </div>
                </div>

                {/* General Overview Summary */}
                <div className="content-card">
                  <h2 className="card-title mb-xs">Executive Summary &amp; General Remarks</h2>
                  <p className="card-subtitle mb-md">
                    Summarize overall property state, smoke alarms, utility meters, or general maintenance
                  </p>
                  <textarea
                    disabled={isLocked}
                    value={report.generalSummary}
                    onChange={(e) => setReport({ ...report, generalSummary: e.target.value })}
                    rows={4}
                    placeholder="Overall condition of the property, smoke alarm verification, general cleanliness, tenant feedback..."
                  />
                </div>

                {/* Next Tab Button */}
                <div className="flex justify-end mt-md">
                  <button
                    type="button"
                    onClick={() => setActiveTab('areas')}
                    className="btn-primary flex-center gap-xs"
                  >
                    <span>Continue to Rooms Checklist</span>
                    <CheckSquare size={15} />
                  </button>
                </div>
              </div>
            )}

            {/* ==========================================================================
                TAB 2: ROOMS & CHECKLISTS
                ========================================================================== */}
            {activeTab === 'areas' && (
              <div>
                {/* Quick Metrics Bar */}
                <div className="flex-between mb-md flex-wrap gap-xs">
                  <div className="flex items-center gap-xs">
                    <span className="badge-pill bg-emerald-950 text-emerald-400 border border-emerald-800/40">
                      {cleanChecks} Clean
                    </span>
                    {flaggedChecks > 0 && (
                      <span className="badge-pill bg-amber-950 text-amber-400 border border-amber-800/40">
                        {flaggedChecks} Flagged Defect{flaggedChecks > 1 ? 's' : ''}
                      </span>
                    )}
                    <span className="badge-pill bg-slate-800 text-slate-300">
                      {totalChecks} Total Checks
                    </span>
                  </div>

                  {!isLocked && (
                    <button
                      type="button"
                      onClick={() => setShowAddAreaModal(true)}
                      className="btn-secondary btn-sm flex-center gap-xs"
                    >
                      <Plus size={14} />
                      <span>Add Custom Room</span>
                    </button>
                  )}
                </div>

                {/* Move-Out Quick Comparison Status Bar */}
                {report.inspectionType === 'move-out' && (
                  <div className="condition-locker-card mb-md">
                    <div className="flex-between flex-wrap gap-xs">
                      <div className="flex items-center gap-xs">
                        <Columns2 size={15} className="text-sky-400" />
                        <span className="text-xs font-semibold text-slate-200">
                          {linkedMoveInReport
                            ? `Comparing side-by-side with Move-In (${linkedMoveInReport.inspectionDate})`
                            : 'Link a Move-In inspection to unlock side-by-side item photo comparison'}
                        </span>
                      </div>
                      {!isLocked && availableMoveInReports.length > 0 && (
                        <select
                          value={report.linkedMoveInId || ''}
                          onChange={(e) => handleLinkMoveIn(e.target.value)}
                          className="hub-room-select text-xs"
                        >
                          <option value="">No Move-In Linked</option>
                          {availableMoveInReports.map((mi) => (
                            <option key={mi.id} value={mi.id}>
                              {mi.propertyAddress || 'Untitled'} ({mi.inspectionDate})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                )}

                {/* List of Area Accordions */}
                <div className="space-y-md">
                  {report.areas.map((area, idx) => {
                    const matchedMoveInArea = linkedMoveInReport
                      ? linkedMoveInReport.areas.find(
                          (ma) => ma.name.trim().toLowerCase() === area.name.trim().toLowerCase()
                        ) || linkedMoveInReport.areas[idx]
                      : undefined;

                    return (
                      <AreaSection
                        key={area.id}
                        area={area}
                        index={idx}
                        reportId={report.id}
                        linkedMoveInArea={matchedMoveInArea}
                        linkedMoveInDate={linkedMoveInReport?.inspectionDate}
                        isLocked={isLocked}
                        onUpdate={handleUpdateArea}
                        onDelete={
                          !isLocked && report.areas.length > 1
                            ? () => handleDeleteArea(area.id)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>

                {/* Add Custom Room Modal */}
                {showAddAreaModal && (
                  <div className="modal-backdrop" onClick={() => setShowAddAreaModal(false)}>
                    <div className="modal-container" onClick={(e) => e.stopPropagation()}>
                      <div className="modal-header">
                        <h3 className="modal-title">Add Custom Inspection Room</h3>
                        <button
                          type="button"
                          onClick={() => setShowAddAreaModal(false)}
                          className="btn-icon-circle"
                        >
                          ✕
                        </button>
                      </div>
                      <form onSubmit={handleAddArea} className="p-md">
                        <label className="input-label">Room / Area Name</label>
                        <input
                          type="text"
                          value={newAreaName}
                          onChange={(e) => setNewAreaName(e.target.value)}
                          placeholder="e.g. Home Office, Attic, Pool Area, Basement"
                          className="mb-md"
                          autoFocus
                          required
                        />
                        <div className="flex justify-end gap-xs">
                          <button
                            type="button"
                            onClick={() => setShowAddAreaModal(false)}
                            className="btn-secondary btn-sm"
                          >
                            Cancel
                          </button>
                          <button type="submit" className="btn-primary btn-sm">
                            Create Room
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                {/* Navigation buttons */}
                <div className="flex-between mt-lg">
                  <button
                    type="button"
                    onClick={() => setActiveTab('details')}
                    className="btn-secondary flex-center gap-xs"
                  >
                    <span>Back to Details</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('photos')}
                    className="btn-primary flex-center gap-xs"
                  >
                    <span>Review Photos ({totalPhotos})</span>
                    <Camera size={15} />
                  </button>
                </div>
              </div>
            )}

            {/* ==========================================================================
                TAB 3: EVIDENCE PHOTOS OVERVIEW
                ========================================================================== */}
            {activeTab === 'photos' && (
              <div>
                {/* Storage & Compression Banner */}
                <div className="content-card mb-md">
                  <div className="flex-between flex-wrap gap-md">
                    <div>
                      <h2 className="card-title flex-center gap-xs">
                        <Sparkles size={18} className="text-accent" />
                        <span>Smart Photo Compression Engine</span>
                      </h2>
                      <p className="card-subtitle mt-xs">
                        Auto-compressed (1280px max, WebP/JPEG &lt;200KB) and stored on Cloudflare R2
                      </p>
                    </div>

                    <div className="text-right">
                      <div className="text-lg font-bold text-white">
                        {formatBytes(totalCompressedBytes)}
                      </div>
                      <div className="text-xs text-emerald-400 font-semibold">
                        Saved {totalSavings}% (from {formatBytes(totalOriginalBytes)})
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Photo Upload Hub */}
                <div className="photo-upload-hub">
                  <div className="photo-upload-hub-header">
                    <div>
                      <h3 className="card-title flex-center gap-xs">
                        <Camera size={18} className="text-accent" />
                        <span>Add Evidence Photos</span>
                      </h3>
                      <p className="card-subtitle mt-2xs">
                        Take a live photo on-site, select from gallery, or import an entire folder
                      </p>
                    </div>

                    <div className="hub-room-select-group">
                      <label className="text-xs font-bold text-muted uppercase">Assign to Room:</label>
                      <select
                        value={currentUploadTargetId}
                        onChange={(e) => setHubTargetAreaId(e.target.value)}
                        className="hub-room-select"
                      >
                        {report.areas.map((area) => (
                          <option key={area.id} value={area.id}>
                            {area.name} ({area.photos?.length || 0} photos)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Hidden Inputs for Hub */}
                  <input
                    ref={hubCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => e.target.files && handleHubFiles(Array.from(e.target.files))}
                    className="hidden"
                  />
                  <input
                    ref={hubFileInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => e.target.files && handleHubFiles(Array.from(e.target.files))}
                    className="hidden"
                  />
                  <input
                    ref={hubFolderInputRef}
                    type="file"
                    // @ts-expect-error webkitdirectory is standard in HTML5 for folder upload
                    webkitdirectory=""
                    directory=""
                    multiple
                    onChange={(e) => e.target.files && handleHubFiles(Array.from(e.target.files))}
                    className="hidden"
                  />
                  <input
                    ref={hubReplaceInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleHubReplaceFileChange}
                    className="hidden"
                  />

                  {/* 3 Prominent Action Buttons & Drag/Drop Zone */}
                  {isLocked ? (
                    <div className="locked-banner mb-0">
                      <div className="locked-banner-left">
                        <Lock size={16} className="text-emerald-400 shrink-0" />
                        <span className="text-xs text-slate-200">
                          This inspection is currently locked. Unlock it to take or upload more photos.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleUnlockReport}
                        className="btn-primary btn-sm flex-center gap-xs"
                      >
                        <Unlock size={13} />
                        <span>Unlock to Add Photos</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="photo-actions-grid">
                        <button
                          type="button"
                          onClick={() => setShowHubMultiShot(true)}
                          disabled={hubIsCompressing}
                          className="btn-primary photo-action-btn"
                          title="Open live multi-shot camera to take continuous photos in this room"
                        >
                          <Camera size={16} className="stroke-[2.5]" />
                          <span>Multi-Shot Camera</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => hubFileInputRef.current?.click()}
                          disabled={hubIsCompressing}
                          className="btn-secondary photo-action-btn"
                          title="Select one or multiple photos from gallery or files"
                        >
                          <ImageIcon size={16} />
                          <span>Select Photos</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => hubFolderInputRef.current?.click()}
                          disabled={hubIsCompressing}
                          className="btn-secondary photo-action-btn"
                          title="Upload all photos directly from an entire folder"
                        >
                          <FolderOpen size={16} />
                          <span>Load from Folder</span>
                        </button>
                      </div>

                      {/* Drag & Drop Zone */}
                      <div
                        className={`photo-drop-zone ${hubIsDragging ? 'dragging' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setHubIsDragging(true);
                        }}
                        onDragLeave={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setHubIsDragging(false);
                        }}
                        onDrop={handleHubDrop}
                      >
                        <UploadCloud size={20} className="text-muted mb-2xs" />
                        <p className="drop-zone-text">
                          Drag &amp; drop photos or whole folders into{' '}
                          <strong>
                            {report.areas.find((a) => a.id === currentUploadTargetId)?.name || 'the selected room'}
                          </strong>
                        </p>
                      </div>
                    </>
                  )}

                  {/* Compression Progress Bar */}
                  {hubIsCompressing && hubProgress && (
                    <div className="compression-progress-card mt-sm">
                      <div className="flex-between text-xs font-semibold mb-xs">
                        <span className="flex-center gap-xs text-accent">
                          <Sparkles size={14} className="animate-spin" />
                          <span>Compressing &amp; Uploading Photos to Cloudflare R2...</span>
                        </span>
                        <span>
                          {hubProgress.current} / {hubProgress.total}
                        </span>
                      </div>
                      <div className="progress-bar-bg">
                        <div
                          className="progress-bar-fill"
                          style={{
                            width: `${(hubProgress.current / hubProgress.total) * 100}%`
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Multi-Shot Live Camera Viewfinder Modal for Hub */}
                  {showHubMultiShot && (
                    <MultiShotCameraModal
                      areaName={report.areas.find((a) => a.id === currentUploadTargetId)?.name || 'Inspection Area'}
                      onSave={handleHubMultiShotSave}
                      onClose={() => setShowHubMultiShot(false)}
                    />
                  )}
                </div>

                {/* Photos Grouped by Area */}
                {totalPhotos === 0 ? (
                  <div className="content-card text-center py-xl">
                    <Camera size={36} className="text-muted mx-auto mb-xs" />
                    <h3 className="text-base font-bold text-slate-200 mb-xs">No Photos Captured Yet</h3>
                    <p className="text-xs text-muted max-w-md mx-auto mb-md">
                      Use the uploader above to take a photo with your camera, pick pictures from your gallery,
                      or load an entire folder. You can also add photos directly within each room in the 'Rooms' tab.
                    </p>
                    <div className="flex-center gap-xs">
                      <button
                        type="button"
                        onClick={() => hubCameraInputRef.current?.click()}
                        className="btn-primary btn-sm flex-center gap-xs"
                      >
                        <Camera size={14} />
                        <span>Take First Photo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('areas')}
                        className="btn-secondary btn-sm flex-center gap-xs"
                      >
                        <CheckSquare size={14} />
                        <span>Go to Rooms Checklist</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-lg">
                    {report.areas
                      .filter((a) => a.photos && a.photos.length > 0)
                      .map((area) => (
                        <div key={area.id} className="content-card">
                          <div className="flex-between mb-sm">
                            <h3 className="text-sm font-bold text-slate-100 flex-center gap-xs">
                              <span>{area.name}</span>
                              <span className="badge-pill bg-slate-800 text-slate-300">
                                {area.photos.length} photo{area.photos.length > 1 ? 's' : ''}
                              </span>
                            </h3>

                            <div className="flex items-center gap-xs">
                              <span className={`condition-pill ${area.overallCondition}`}>
                                {area.overallCondition.toUpperCase()}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setHubTargetAreaId(area.id);
                                  hubFileInputRef.current?.click();
                                }}
                                className="btn-secondary btn-sm flex-center gap-2xs text-xs"
                                title={`Add more photos to ${area.name}`}
                              >
                                <Plus size={13} />
                                <span>Add More</span>
                              </button>
                            </div>
                          </div>

                          <div className="photos-grid">
                            {area.photos.map((photo) => (
                              <div key={photo.id} className="photo-card">
                                <div className="photo-image-wrapper">
                                  <img
                                    src={photo.dataUrl}
                                    alt={photo.caption || 'Evidence'}
                                    className="photo-thumb"
                                  />
                                  {!isLocked && (
                                    <div className="photo-overlay-actions">
                                      <button
                                        type="button"
                                        onClick={() => triggerHubReplacePhoto(area.id, photo.id)}
                                        title="Change / replace this photo"
                                        className="btn-icon-blur"
                                      >
                                        <RefreshCw size={13} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleHubDeletePhoto(area.id, photo.id)}
                                        title="Delete photo"
                                        className="btn-icon-blur text-danger"
                                      >
                                        <Trash2 size={13} />
                                      </button>
                                    </div>
                                  )}
                                  <div className="photo-size-tag">
                                    <span>{formatBytes(photo.compressedSize)}</span>
                                    <span className="text-emerald-400 ml-1 font-bold">
                                      (-
                                      {photo.originalSize > 0
                                        ? Math.round(
                                            ((photo.originalSize - photo.compressedSize) /
                                              photo.originalSize) *
                                              100
                                          )
                                        : 0}
                                      %)
                                    </span>
                                  </div>
                                </div>
                                <div className="photo-card-body">
                                  <input
                                    type="text"
                                    disabled={isLocked}
                                    value={photo.caption}
                                    onChange={(e) =>
                                      handleHubUpdatePhotoCaption(area.id, photo.id, e.target.value)
                                    }
                                    placeholder={isLocked ? 'No caption provided' : 'Add photo caption...'}
                                    className="photo-caption-input"
                                  />
                                  <div className="photo-meta-row mt-xs">
                                    <span>
                                      {photo.width}×{photo.height}px
                                    </span>
                                    <span>
                                      {new Date(photo.takenAt).toLocaleDateString()}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                )}

                {/* Navigation buttons */}
                <div className="flex-between mt-lg">
                  <button
                    type="button"
                    onClick={() => setActiveTab('areas')}
                    className="btn-secondary flex-center gap-xs"
                  >
                    <span>Back to Rooms</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('signatures')}
                    className="btn-primary flex-center gap-xs"
                  >
                    <span>Proceed to Signatures</span>
                    <PenTool size={15} />
                  </button>
                </div>
              </div>
            )}

            {/* ==========================================================================
                TAB 4: SIGNATURES & HANDOVER
                ========================================================================== */}
            {activeTab === 'signatures' && (
              <div>
                {/* Keys Handover Section - Omitted for Routine Inspections */}
                {report.inspectionType !== 'routine' && (
                  <div className="content-card">
                    <div className="card-title-group">
                      <div>
                        <h2 className="card-title">Keys &amp; Access Handover</h2>
                        <p className="card-subtitle">Document key quantities and access fobs/remotes provided</p>
                      </div>
                      <Key size={18} className="text-accent" />
                    </div>

                    <div className="form-grid-2 mb-md">
                      <div>
                        <label className="input-label">Keys Count Provided</label>
                        <input
                          type="number"
                          min="0"
                          value={report.keysHandover?.keysProvided || 0}
                          onChange={(e) =>
                            setReport({
                              ...report,
                              keysHandover: {
                                ...report.keysHandover,
                                keysProvided: parseInt(e.target.value) || 0
                              }
                            })
                          }
                        />
                      </div>

                      <div>
                        <label className="input-label">Remotes / Access Fobs Provided</label>
                        <input
                          type="number"
                          min="0"
                          value={report.keysHandover?.remotesProvided || 0}
                          onChange={(e) =>
                            setReport({
                              ...report,
                              keysHandover: {
                                ...report.keysHandover,
                                remotesProvided: parseInt(e.target.value) || 0
                              }
                            })
                          }
                        />
                      </div>
                    </div>

                    <div>
                      <label className="input-label">Key Handover Notes</label>
                      <input
                        type="text"
                        value={report.keysHandover?.notes || ''}
                        onChange={(e) =>
                          setReport({
                            ...report,
                            keysHandover: {
                              ...report.keysHandover,
                              notes: e.target.value
                            }
                          })
                        }
                        placeholder="e.g. 2x Front door, 1x Mailbox, 2x Garage remotes tested"
                      />
                    </div>
                  </div>
                )}

                {/* Digital Signatures Grid */}
                <div className="content-card">
                  <div className="flex-between flex-wrap gap-xs mb-xs">
                    <div>
                      <h2 className="card-title">Dual-Party Digital Sign-Off &amp; Condition Lock</h2>
                      <p className="card-subtitle">
                        Once both Landlord / Agent and Tenant sign below, this report locks with a
                        verified UTC timestamp. You can unlock anytime if you need to correct an error.
                      </p>
                    </div>
                    {isLocked ? (
                      <div className="flex items-center gap-xs">
                        <span className="locked-pill-badge">
                          <Lock size={11} /> Locked UTC
                        </span>
                        <button
                          type="button"
                          onClick={handleUnlockReport}
                          className="btn-secondary btn-sm flex-center gap-xs"
                        >
                          <Unlock size={12} />
                          <span>Unlock to Edit</span>
                        </button>
                      </div>
                    ) : (
                      (report.landlordSignatureUrl || report.signatures?.inspector?.signatureData) &&
                      (report.tenantSignatureUrl || report.signatures?.tenant?.signatureData) && (
                        <button
                          type="button"
                          onClick={handleLockReport}
                          className="btn-primary btn-sm flex-center gap-xs"
                        >
                          <Lock size={12} />
                          <span>Re-Lock &amp; Seal Report</span>
                        </button>
                      )
                    )}
                  </div>

                  <div className="form-grid-2 mt-md">
                    {/* Landlord / Agent Signature */}
                    <SignaturePad
                      title="Landlord / Agent Sign-Off"
                      signerName={report.inspectorName || report.landlordName || 'Landlord / Agent'}
                      initialSignature={
                        report.landlordSignatureUrl || report.signatures?.inspector?.signatureData
                      }
                      disabled={isLocked}
                      signedTimestamp={report.signedAt}
                      onUnlock={handleUnlockReport}
                      onSave={(signatureData) => handleDualPartySignature('landlord', signatureData)}
                    />

                    {/* Tenant / Client Signature */}
                    <SignaturePad
                      title="Tenant Acknowledgement"
                      signerName={report.tenantName || 'Tenant / Client'}
                      initialSignature={
                        report.tenantSignatureUrl || report.signatures?.tenant?.signatureData
                      }
                      disabled={isLocked}
                      signedTimestamp={report.signedAt}
                      onUnlock={handleUnlockReport}
                      onSave={(signatureData) => handleDualPartySignature('tenant', signatureData)}
                    />
                  </div>
                </div>

                {/* Complete & Export CTA */}
                <div className="content-card bg-gradient-to-r from-sky-950/80 to-blue-900/60 border-sky-800/40 text-center py-lg">
                  <CheckCircle2 size={36} className="text-emerald-400 mx-auto mb-xs" />
                  <h3 className="text-base font-bold text-white mb-2xs">
                    {isLocked
                      ? 'Condition Report Locked & Ready to Share'
                      : 'Inspection Ready for Timestamped A4 PDF'}
                  </h3>
                  <p className="text-xs text-slate-300 max-w-md mx-auto mb-md">
                    {report.areas.length} rooms, {totalChecks} checks, {totalPhotos} R2 evidence photos
                    {linkedMoveInReport ? ', side-by-side Move-In comparison' : ''}
                    {report.signedAt
                      ? `, sealed ${new Date(report.signedAt).toUTCString()}`
                      : ''}.
                  </p>

                  <div className="flex-center gap-sm flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewTarget(report);
                        setShowPreviewModal(true);
                      }}
                      className="btn-secondary flex-center gap-xs"
                    >
                      <Eye size={15} />
                      <span>Preview A4 Document</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleShareOrDownloadReport(report)}
                      disabled={isExporting}
                      className="btn-primary flex-center gap-xs"
                    >
                      <Share2 size={15} />
                      <Download size={14} />
                      <span>{isExporting ? 'Generating PDF...' : '1-Tap Share / Download PDF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleBackToDashboard}
                      className="btn-secondary flex-center gap-xs"
                    >
                      <Save size={15} />
                      <span>Save &amp; Close Inspection</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ==========================================================================
                TAB 5: OPEN-HOUSE QR SIGN-IN & PROPERTY PACK SENDER
                ========================================================================== */}
            {activeTab === 'open-house' && (
              <OpenHouseTab
                report={report}
                onUpdatePropertyPackUrl={(propertyPackUrl) =>
                  setReport({ ...report, propertyPackUrl })
                }
                onUpdatePropertyPackFiles={(propertyPackFiles) =>
                  setReport({ ...report, propertyPackFiles })
                }
                onSaveAndClose={handleBackToDashboard}
              />
            )}
          </div>
        )}
      </main>

      {/* ==========================================================================
          Persistent Mobile Sticky Dock (Editor Mode)
          ========================================================================== */}
      {currentView === 'editor' && (
        <div className="mobile-dock">
          <div className="mobile-dock-content">
            <div className="dock-stats">
              <span className="text-xs font-bold text-slate-200">
                {report.areas.length} Rooms
              </span>
              <span className="text-muted text-xs">•</span>
              <span className="text-xs font-semibold text-emerald-400">
                {totalPhotos} Photos
              </span>
              {flaggedChecks > 0 && (
                <>
                  <span className="text-muted text-xs">•</span>
                  <span className="text-xs font-semibold text-amber-400">
                    {flaggedChecks} Flagged
                  </span>
                </>
              )}
            </div>

            <div className="flex-center gap-xs">
              <button
                type="button"
                onClick={() => {
                  setPreviewTarget(report);
                  setShowPreviewModal(true);
                }}
                className="btn-secondary btn-sm flex-center gap-2xs"
              >
                <Eye size={13} />
                <span className="hidden sm:inline">Preview</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownloadReport(report)}
                disabled={isExporting}
                className="btn-primary btn-sm flex-center gap-xs"
              >
                <Download size={14} />
                <span>{isExporting ? 'Exporting...' : 'Export A4'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==========================================================================
          A4 PDF Live Preview & Direct Download Modal
          ========================================================================== */}
      {showPreviewModal && (
        <PDFPreviewModal
          report={previewTarget || report}
          linkedMoveInReport={findLinkedMoveIn(previewTarget || report)}
          onClose={() => {
            setShowPreviewModal(false);
            setPreviewTarget(null);
          }}
        />
      )}

      {/* ==========================================================================
          Cloud Authentication & Database Connection Modal
          ========================================================================== */}
      {showAuthModal && (
        <AuthModal
          currentUser={currentUser}
          onClose={() => setShowAuthModal(false)}
          onAuthChange={(user) => {
            setCurrentUser(user);
            if (user) {
              handleSyncCloud();
            }
          }}
        />
      )}
    </div>
  );
};

export default App;
