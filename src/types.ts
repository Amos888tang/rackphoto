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
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  empNo: string;
  category: string;
  note: string;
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

export interface UploadResult {
  status: 'success' | 'error';
  message: string;
  loanNo?: string;
  uploadedCount?: number;
  failedCount?: number;
  totalPhotos?: number;
  failed?: Array<{ originalName: string; reason: string }>;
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
  '裝車照',
  '簽收單',
  '成品架號',
  '歸還確認',
  '異常紀錄',
] as const;
