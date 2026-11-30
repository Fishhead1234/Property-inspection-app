import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  toReportType,
  type InspectionReport,
  type InspectionArea,
  type InspectionType
} from '../types/inspection';

interface InspectionDB extends DBSchema {
  reports: {
    key: string;
    value: InspectionReport;
    indexes: { 'by-date': string };
  };
}

const DB_NAME = 'inspecta4_db';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase<InspectionDB>> | null = null;

function getDB(): Promise<IDBPDatabase<InspectionDB>> {
  if (!dbPromise) {
    dbPromise = openDB<InspectionDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const store = db.createObjectStore('reports', { keyPath: 'id' });
        store.createIndex('by-date', 'inspectionDate');
      },
    });
  }
  return dbPromise;
}

export interface RoomTemplateDef {
  name: string;
  items: string[];
}

export interface PropertyTemplateOption {
  bedrooms: number; // 0 = Studio, 1..6 = Bedrooms
  label: string;
  shortLabel: string;
  description: string;
  rooms: RoomTemplateDef[];
}

const ENTRANCE_ROOM: RoomTemplateDef = {
  name: 'Entrance & Hallway',
  items: ['Front Door, Locks & Keys', 'Flooring / Doormat', 'Walls & Skirting', 'Light Fitting & Switches']
};

const LIVING_DINING_ROOM: RoomTemplateDef = {
  name: 'Living & Dining Room',
  items: ['Walls & Baseboards', 'Ceiling & Light Fittings', 'Windows & Blinds/Curtains', 'Power Outlets & Air Conditioning', 'Flooring / Carpet']
};

const SECOND_LIVING_ROOM: RoomTemplateDef = {
  name: 'Second Living / Rumpus Room',
  items: ['Walls & Skirting', 'Ceiling & Lighting', 'Windows & Coverings', 'Flooring / Carpet', 'Power Outlets']
};

const KITCHEN_ROOM: RoomTemplateDef = {
  name: 'Kitchen & Pantry',
  items: ['Oven, Cooktop & Grill', 'Rangehood & Filters', 'Benchtop & Splashback', 'Sink, Taps & Drainage', 'Cupboards, Drawers & Pantry', 'Dishwasher Interior']
};

const STUDIO_LIVING_SLEEPING: RoomTemplateDef = {
  name: 'Open-Plan Living & Sleeping Area',
  items: ['Walls & Skirting', 'Ceiling & Light Fittings', 'Windows & Blinds/Curtains', 'Built-in Wardrobe / Storage', 'Power Outlets & Heat Pump/AC', 'Flooring / Carpet']
};

const KITCHENETTE_ROOM: RoomTemplateDef = {
  name: 'Kitchenette / Kitchen',
  items: ['Cooktop / Oven / Microwave', 'Rangehood & Filters', 'Benchtop & Splashback', 'Sink, Taps & Drainage', 'Cupboards & Drawers']
};

const MASTER_BEDROOM: RoomTemplateDef = {
  name: 'Master Bedroom',
  items: ['Door & Hardware', 'Built-in Wardrobe & Shelving', 'Windows & Window Coverings', 'Walls, Ceiling & Outlets', 'Carpet / Timber Floor']
};

function makeBedroom(num: number): RoomTemplateDef {
  return {
    name: `Bedroom ${num}`,
    items: ['Door & Handle', 'Wardrobe & Mirrors', 'Window & Flyscreens', 'Walls, Ceiling & Floor']
  };
}

const MAIN_BATHROOM: RoomTemplateDef = {
  name: 'Main Bathroom & Toilet',
  items: ['Vanity, Basin & Mirror', 'Shower Recess, Screen & Rose', 'Bathtub & Sealant', 'Toilet Pan, Seat & Cistern', 'Exhaust Fan & Towel Rails']
};

const ENSUITE_BATHROOM: RoomTemplateDef = {
  name: 'Master Ensuite',
  items: ['Vanity, Basin & Mirror', 'Shower Recess & Glass Screen', 'Toilet Pan & Cistern', 'Exhaust Fan & Heated Towel Rail', 'Floor Tiles & Grouting']
};

const THIRD_BATHROOM: RoomTemplateDef = {
  name: 'Bathroom 3 / Guest Bath',
  items: ['Vanity, Basin & Mirror', 'Shower / Tub & Tapware', 'Toilet Pan & Seat', 'Exhaust Fan & Flooring']
};

const LAUNDRY_ROOM: RoomTemplateDef = {
  name: 'Laundry Area',
  items: ['Laundry Tub & Tapware', 'Washing Machine Connections', 'Floor Tiling & Waste Drain', 'Dryer Exhaust Space']
};

const BALCONY_YARD_ROOM: RoomTemplateDef = {
  name: 'Balcony / Patio / Yard',
  items: ['Balcony Tiles / Decking / Lawn', 'Balustrade, Railings & Fencing', 'Sliding Doors & Flyscreens', 'External Lighting & Tap']
};

const GARAGE_PARKING_ROOM: RoomTemplateDef = {
  name: 'Garage & Parking',
  items: ['Garage Roller Door & Remote', 'Floor / Oil Stains Check', 'Light & Power Point', 'Storage Area']
};

export const PROPERTY_TEMPLATES: PropertyTemplateOption[] = [
  {
    bedrooms: 0,
    label: 'Studio Apartment',
    shortLabel: 'Studio',
    description: 'Open-plan studio with kitchenette, bathroom, laundry & balcony',
    rooms: [
      ENTRANCE_ROOM,
      STUDIO_LIVING_SLEEPING,
      KITCHENETTE_ROOM,
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM
    ]
  },
  {
    bedrooms: 1,
    label: '1-Bedroom Apartment / Unit',
    shortLabel: '1 Bed',
    description: '1 bedroom, living/dining, kitchen, bathroom, laundry & balcony/parking',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM
    ]
  },
  {
    bedrooms: 2,
    label: '2-Bedroom Home / Unit',
    shortLabel: '2 Bed',
    description: '2 bedrooms, living/dining, kitchen, bathroom, laundry, outdoor & parking',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      makeBedroom(2),
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM,
      GARAGE_PARKING_ROOM
    ]
  },
  {
    bedrooms: 3,
    label: '3-Bedroom House',
    shortLabel: '3 Bed',
    description: '3 bedrooms, master ensuite, main bathroom, kitchen, living, yard & garage',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      ENSUITE_BATHROOM,
      makeBedroom(2),
      makeBedroom(3),
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM,
      GARAGE_PARKING_ROOM
    ]
  },
  {
    bedrooms: 4,
    label: '4-Bedroom Family House',
    shortLabel: '4 Bed',
    description: '4 bedrooms, ensuite, main bath, living/dining, kitchen, laundry, yard & garage',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      ENSUITE_BATHROOM,
      makeBedroom(2),
      makeBedroom(3),
      makeBedroom(4),
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM,
      GARAGE_PARKING_ROOM
    ]
  },
  {
    bedrooms: 5,
    label: '5-Bedroom Large House',
    shortLabel: '5 Bed',
    description: '5 bedrooms, 2 living areas, ensuite, main bath, kitchen, laundry, yard & garage',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      SECOND_LIVING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      ENSUITE_BATHROOM,
      makeBedroom(2),
      makeBedroom(3),
      makeBedroom(4),
      makeBedroom(5),
      MAIN_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM,
      GARAGE_PARKING_ROOM
    ]
  },
  {
    bedrooms: 6,
    label: '6-Bedroom Executive House',
    shortLabel: '6 Bed',
    description: '6 bedrooms, 2 living areas, 3 bathrooms, kitchen, laundry, yard & double garage',
    rooms: [
      ENTRANCE_ROOM,
      LIVING_DINING_ROOM,
      SECOND_LIVING_ROOM,
      KITCHEN_ROOM,
      MASTER_BEDROOM,
      ENSUITE_BATHROOM,
      makeBedroom(2),
      makeBedroom(3),
      makeBedroom(4),
      makeBedroom(5),
      makeBedroom(6),
      MAIN_BATHROOM,
      THIRD_BATHROOM,
      LAUNDRY_ROOM,
      BALCONY_YARD_ROOM,
      GARAGE_PARKING_ROOM
    ]
  }
];

export function formatBedroomLabel(bedrooms?: number): string {
  if (bedrooms === undefined || bedrooms === null) return '2 Bed';
  if (bedrooms === 0) return 'Studio';
  return `${bedrooms} Bed`;
}

export function buildAreasForBedrooms(bedrooms: number): InspectionArea[] {
  const clamped = Math.max(0, Math.min(6, Math.round(bedrooms)));
  const template =
    PROPERTY_TEMPLATES.find((t) => t.bedrooms === clamped) || PROPERTY_TEMPLATES[2];

  return template.rooms.map((tmpl, idx) => ({
    id: 'area_' + (idx + 1) + '_' + Math.random().toString(36).substring(2, 6),
    name: tmpl.name,
    overallCondition: 'clean',
    notes: '',
    items: tmpl.items.map((itemName, itemIdx) => ({
      id: 'item_' + (idx + 1) + '_' + (itemIdx + 1) + '_' + Math.random().toString(36).substring(2, 4),
      name: itemName,
      condition: 'clean',
      comment: ''
    })),
    photos: []
  }));
}

export interface CreateReportOptions {
  bedrooms?: number;
  inspectionType?: InspectionType;
  isForSale?: boolean;
  isVacant?: boolean;
  propertyAddress?: string;
  tenantName?: string;
  landlordName?: string;
  inspectorName?: string;
  inspectorCompany?: string;
  inspectorEmail?: string;
  inspectorPhone?: string;
  linkedMoveInId?: string | null;
}

export function createReportFromTemplate(options: CreateReportOptions = {}): InspectionReport {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const bedrooms = options.bedrooms ?? 2;
  const inspectionType: InspectionType = options.inspectionType || 'routine';

  const titleByType: Record<InspectionType, string> = {
    'move-in': 'Move-In Condition Report',
    'move-out': 'Move-Out Condition Report',
    routine: 'Routine Inspection Report',
    'pre-purchase': 'Pre-Purchase Inspection Report',
    'open-home': 'Open Home Visitor Sign-In'
  };

  return {
    id: 'rep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    title: titleByType[inspectionType],
    propertyAddress: options.propertyAddress || '',
    bedrooms,
    isForSale: Boolean(options.isForSale),
    isVacant: options.isVacant !== undefined ? Boolean(options.isVacant) : inspectionType === 'move-out',
    inspectionDate: dateStr,
    inspectionType,
    reportType: toReportType(inspectionType),
    linkedMoveInId: options.linkedMoveInId ?? null,
    landlordSignatureUrl: null,
    tenantSignatureUrl: null,
    signedAt: null,
    isLocked: false,
    propertyPackUrl: null,
    propertyPackFiles: [],
    inspectorName: options.inspectorName ?? 'Alex Mercer',
    inspectorCompany: options.inspectorCompany ?? 'Apex Property Management',
    inspectorEmail: options.inspectorEmail ?? 'alex.mercer@apexpm.com',
    inspectorPhone: options.inspectorPhone ?? '+1 (555) 234-8901',
    tenantName: options.tenantName ?? '',
    landlordName: options.landlordName ?? '',
    generalSummary: '',
    areas: buildAreasForBedrooms(bedrooms),
    signatures: {
      inspector: {
        name: options.inspectorName ?? 'Alex Mercer',
        signatureData: '',
        date: dateStr
      }
    },
    keysHandover: {
      keysProvided: 0,
      remotesProvided: 0,
      notes: ''
    },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
}

export function createDefaultNewReport(): InspectionReport {
  return createReportFromTemplate({ bedrooms: 2, inspectionType: 'routine' });
}

export async function saveReport(report: InspectionReport): Promise<void> {
  const db = await getDB();
  report.updatedAt = new Date().toISOString();
  await db.put('reports', report);
}

export async function getReport(id: string): Promise<InspectionReport | undefined> {
  const db = await getDB();
  return db.get('reports', id);
}

export async function getAllReports(): Promise<InspectionReport[]> {
  const db = await getDB();
  return db.getAll('reports');
}

export async function deleteReport(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('reports', id);
}
