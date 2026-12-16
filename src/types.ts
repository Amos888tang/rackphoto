export interface UserProfile {
  id: string;
  username: string;
  name: string;
  empNo: string;
  department: string;
  role: string;
}

export interface LoanSummary {
  fullDocNo: string;
  releaseType?: string;
  serialNumber?: string;
  lendDate: string;
  expectedReturnDate: string;
  vendorName: string;
  loanLocation: string;
  driverInfo: string;
  driverPlate: string;
  rackCount: number;
  staffKeeper: string;
  status: string;
  rackPreview: string[];
  totalRackCodes: number;
  photoCount: number;
}

export interface RackItem {
  itemNo: number;
  rackCode: string;
  isReturned: boolean;
  returnStatus: string;
  notes: string;
}

export interface UploadedPhotoMeta {
  filename: string;
  displayName?: string;
  folder?: string;
  originalName?: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  empNo: string;
  category: string;
  originalCategory?: string;
  note: string;
  ocrStatus?: 'matched' | 'mismatch' | 'incomplete' | 'unreadable' | '';
  detectedRacks?: string[];
  matchedRacks?: string[];
  mismatchedRacks?: string[];
  partialRacks?: string[];
  qrRacks?: string[];
  checkStatus?: string;
}

export interface LoanDetail {
  id: string;
  fullDocNo: string;
  releaseType: string;
  lendDate: string;
  expectedReturnDate: string;
  vendorId: string;
  vendorName: string;
  loanLocation: string;
  driverInfo: string;
  driverPlate: string;
  rackCount: number;
  staffKeeper: string;
  status: string;
  racks: RackItem[];
  rackCodes: string[];
  photoCount: number;
  photos: UploadedPhotoMeta[];
}

export interface QueuedPhoto {
  id: string;
  file: File;
  originalName: string;
  originalSize: number;
  compressedSize: number;
  previewUrl: string;
}

export interface ExcelWriteResult {
  status: string;
  excelPath?: string;
  appended?: number;
  totalRows?: number;
  pending?: number;
  message?: string;
}

export interface OcrUploadSummary {
  warningCount: number;
  autoAnomalyCount: number;
  manualAnomalyCount: number;
  matchedCount: number;
  incompleteCount?: number;
  unreadableCount: number;
  engineError?: string;
  warningPhotos: UploadedPhotoMeta[];
  autoAnomalyPhotos: UploadedPhotoMeta[];
  excelResult?: ExcelWriteResult | null;
}

export interface UploadResult {
  status: 'success' | 'error';
  message: string;
  loanNo?: string;
  uploadedCount?: number;
  failedCount?: number;
  uploaded?: UploadedPhotoMeta[];
  totalPhotos?: number;
  expectedRacks?: string[];
  ocrSummary?: OcrUploadSummary;
  failed?: Array<{ originalName: string; reason: string }>;
}

export interface ResolvePhotoCheckResult {
  status: 'success' | 'error';
  message: string;
  loanNo: string;
  filename: string;
  oldFilename?: string;
  decision: 'confirm_ok' | 'move_to_anomaly';
  excelResult?: ExcelWriteResult | null;
}

export interface DeletePhotosResult {
  status: 'success' | 'error';
  message: string;
  loanNo: string;
  deletedCount: number;
  failedCount: number;
  deleted: string[];
  failed: Array<{ filename: string; reason: string }>;
  totalPhotos: number;
}

export const PHOTO_CATEGORIES = [
  '外借照片',
  '歸還照片',
  '異常照片',
] as const;

export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];
