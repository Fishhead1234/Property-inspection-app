export type InspectionType = 'move-in' | 'move-out' | 'routine' | 'pre-purchase' | 'open-home';

export type ReportType = 'routine' | 'move_in' | 'move_out' | 'pre_purchase' | 'open_home';

export type ConditionRating = 'clean' | 'fair' | 'damaged' | 'na';

export function toReportType(type: InspectionType): ReportType {
  switch (type) {
    case 'move-in':
      return 'move_in';
    case 'move-out':
      return 'move_out';
    case 'pre-purchase':
      return 'pre_purchase';
    case 'open-home':
      return 'open_home';
    default:
      return 'routine';
  }
}

export function fromReportType(type?: ReportType | null): InspectionType {
  switch (type) {
    case 'move_in':
      return 'move-in';
    case 'move_out':
      return 'move-out';
    case 'pre_purchase':
      return 'pre-purchase';
    case 'open_home':
      return 'open-home';
    default:
      return 'routine';
  }
}

export interface PropertyPackFile {
  id: string;
  name: string;
  url: string;
  size: number;
  contentType: string;
  uploadedAt: string;
}

export interface InspectionPhoto {
  id: string;
  dataUrl: string; // Public Cloudflare R2 image URL (never base64 for new uploads)
  r2Key?: string; // Optional Cloudflare R2 object key
  itemId?: string; // Optional RoomItem id for item-level comparison (Walls, Flooring, etc.)
  caption: string;
  originalSize: number; // in bytes
  compressedSize: number; // in bytes
  width: number;
  height: number;
  takenAt: string; // ISO UTC date
}

export interface RoomItem {
  id: string;
  name: string;
  condition: ConditionRating;
  comment: string;
  photo?: InspectionPhoto; // Dedicated item-level photo for Move-In / Move-Out comparison
}

export interface InspectionArea {
  id: string;
  name: string;
  overallCondition: ConditionRating;
  notes: string;
  items: RoomItem[];
  photos: InspectionPhoto[];
}

export interface InspectionSignatures {
  inspector?: {
    name: string;
    signatureData: string; // R2 URL or PNG data URL
    date: string;
  };
  tenant?: {
    name: string;
    signatureData: string; // R2 URL or PNG data URL
    date: string;
  };
}

export interface KeysHandover {
  keysProvided: number;
  remotesProvided: number;
  notes: string;
}

export interface InspectionReport {
  id: string;
  title: string;
  propertyAddress: string;
  bedrooms?: number; // 0 = Studio, 1..6 = 1-6 Bedrooms
  isForSale?: boolean; // true = For Sale
  isVacant?: boolean; // true = Vacant (displays 'For Lease' when not For Sale)
  inspectionDate: string;
  inspectionType: InspectionType;
  reportType?: ReportType; // DB enum mirror: 'routine' | 'move_in' | 'move_out' | 'pre_purchase'
  linkedMoveInId?: string | null; // Nullable FK to original Move-In inspection
  landlordSignatureUrl?: string | null;
  tenantSignatureUrl?: string | null;
  signedAt?: string | null; // UTC ISO timestamp when both parties signed & locked
  isLocked?: boolean; // Read-only condition locker state
  propertyPackUrl?: string | null; // R2 or Google Drive link to floor plan / disclosures
  propertyPackFiles?: PropertyPackFile[]; // Uploaded property files (PDFs, floor plans, LIM, disclosures)
  inspectorName: string;
  inspectorCompany: string;
  inspectorEmail: string;
  inspectorPhone: string;
  tenantName: string;
  landlordName: string;
  generalSummary: string;
  areas: InspectionArea[];
  signatures: InspectionSignatures;
  keysHandover: KeysHandover;
  createdAt: string;
  updatedAt: string;
}

export interface CompressionStats {
  originalBytes: number;
  compressedBytes: number;
  savingsPercentage: number;
}
