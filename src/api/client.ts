import type {
  DeletePhotosResult,
  LoanDetail,
  LoanSummary,
  ResolvePhotoCheckResult,
  UploadResult,
  UserProfile,
} from '../types';
import {
  getCachedPhotoBlob,
  moveCachedPhoto,
  putCachedPhotoBlob,
  removeCachedLoanPhotos,
} from '../utils/photoCache';

const STORAGE_TOKEN_KEY = 'rackphoto_auth_token';
const STORAGE_COMPANY_PIN_KEY = 'rackphoto_company_pin';
const STORAGE_API_URL_KEY = 'rackphoto_api_base_url';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/**
 * 讀取 API 網址順序：
 * 1. 網址列 ?api=https://... 參數（掃碼快速套用並存入 localStorage）
 * 2. localStorage 手動覆寫設定
 * 3. Vite 建置環境變數 VITE_API_BASE_URL
 */
export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get('api');
    if (fromQuery && /^https?:\/\//i.test(fromQuery.trim())) {
      const normalized = normalizeBaseUrl(fromQuery);
      localStorage.setItem(STORAGE_API_URL_KEY, normalized);
      // 清除網址列參數，避免重複覆寫
      params.delete('api');
      const cleanSearch = params.toString();
      const newUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', newUrl);
      return normalized;
    }

    const stored = localStorage.getItem(STORAGE_API_URL_KEY);
    if (stored && stored.trim() !== '') {
      return normalizeBaseUrl(stored);
    }
  }

  const fromEnv = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
  return normalizeBaseUrl(fromEnv);
}

export function setApiBaseUrl(url: string): void {
  const normalized = normalizeBaseUrl(url);
  if (normalized === '') {
    localStorage.removeItem(STORAGE_API_URL_KEY);
  } else {
    localStorage.setItem(STORAGE_API_URL_KEY, normalized);
  }
}

export function getAuthToken(): string {
  return localStorage.getItem(STORAGE_TOKEN_KEY) ?? '';
}

export function setAuthToken(token: string): void {
  if (token) {
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STORAGE_TOKEN_KEY);
  }
}

export function getCompanyPin(): string {
  return localStorage.getItem(STORAGE_COMPANY_PIN_KEY) ?? '';
}

export function setCompanyPin(pin: string): void {
  const trimmed = pin.trim();
  if (trimmed) {
    localStorage.setItem(STORAGE_COMPANY_PIN_KEY, trimmed);
  } else {
    localStorage.removeItem(STORAGE_COMPANY_PIN_KEY);
  }
}

function buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
  const base = getApiBaseUrl();
  if (!base) {
    throw new ApiError('尚未設定公司電腦 API 連線網址，請點擊右上角「連線設定」填入 Tailscale HTTPS 網址', 0, 'NO_API_URL');
  }
  const url = new URL(`${base}${path}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && String(v) !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }
  return url.toString();
}

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: Record<string, unknown>;
    query?: Record<string, string | number | undefined>;
    auth?: boolean;
  } = {}
): Promise<T> {
  const url = buildUrl(path, options.query);
  const headers: Record<string, string> = {};

  if (options.body) {
    headers['Content-Type'] = 'application/json';
  }

  if (options.auth !== false) {
    const token = getAuthToken();
    const companyPin = getCompanyPin();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      headers['X-Auth-Token'] = token;
    }
    if (companyPin) {
      headers['X-Company-Pin'] = companyPin;
    }
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      cache: 'no-store',
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(
      '無法連線至公司電腦，請確認：(1) 電腦已開機且 XAMPP 與 Tailscale 運作中、(2) API 網址為 HTTPS',
      0,
      'NETWORK_ERROR'
    );
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new ApiError(`伺服器回應格式異常 (HTTP ${res.status})`, res.status);
  }

  if (!res.ok || data.status === 'error') {
    const message = typeof data.message === 'string' ? data.message : `請求失敗 (HTTP ${res.status})`;
    const code = typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(message, res.status, code);
  }

  return data as T;
}

export interface HealthStatus {
  status: string;
  serverTime: string;
  xampp?: boolean;
  mysql?: boolean;
  tailscale?: boolean;
  viaTailscale?: boolean;
}

export async function checkHealth(): Promise<HealthStatus> {
  return requestJson<HealthStatus>('/api/health.php', {
    auth: false,
    query: { _t: Date.now() },
  });
}

export async function loginApi(
  companyPin: string,
  username: string,
  password: string
): Promise<{ token: string; expiresAt: string; user: UserProfile }> {
  const deviceInfo = `${navigator.platform || 'mobile'} | ${navigator.userAgent.slice(0, 120)}`;
  const res = await requestJson<{
    status: 'success';
    token: string;
    expiresAt: string;
    user: UserProfile;
  }>('/api/login.php', {
    method: 'POST',
    auth: false,
    body: { companyPin, username, password, deviceInfo },
  });
  setCompanyPin(companyPin);
  setAuthToken(res.token);
  return { token: res.token, expiresAt: res.expiresAt, user: res.user };
}

export async function fetchMeApi(): Promise<UserProfile> {
  const res = await requestJson<{ status: 'success'; user: UserProfile }>('/api/me.php');
  return res.user;
}

export async function logoutApi(): Promise<void> {
  try {
    await requestJson('/api/logout.php', { method: 'POST' });
  } catch {
    // 離線狀態仍清除本機 Token
  } finally {
    setAuthToken('');
  }
}

export async function fetchLoansApi(params: {
  q?: string;
  status?: 'active' | 'all';
  limit?: number;
}): Promise<LoanSummary[]> {
  const res = await requestJson<{ status: 'success'; loans: LoanSummary[] }>('/api/loans.php', {
    query: {
      q: params.q,
      status: params.status ?? 'active',
      limit: params.limit ?? 1000,
    },
  });
  return res.loans;
}

export async function fetchLoanDetailApi(loanNo: string): Promise<LoanDetail> {
  const res = await requestJson<{ status: 'success'; loan: LoanDetail }>('/api/loan-detail.php', {
    query: { loan_no: loanNo, _t: Date.now() },
  });
  return res.loan;
}

export async function fetchAuthenticatedPhotoUrl(
  loanNo: string,
  filename: string,
  size?: number,
  options: { thumb?: boolean; forceNetwork?: boolean } = {}
): Promise<string> {
  const variant = options.thumb ? 'thumb' : 'full';
  if (!options.forceNetwork) {
    const cachedBlob = await getCachedPhotoBlob(loanNo, filename, size, variant);
    if (cachedBlob) {
      return URL.createObjectURL(cachedBlob);
    }
  }

  const url = buildUrl('/api/photo.php', {
    loan_no: loanNo,
    file: filename,
    thumb: options.thumb ? '1' : undefined,
  });
  const token = getAuthToken();
  const companyPin = getCompanyPin();
  const headers: Record<string, string> = {};
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
    headers['X-Auth-Token'] = token;
  }
  if (companyPin) {
    headers['X-Company-Pin'] = companyPin;
  }

  const maxAttempts = 2;
  const timeoutMs = options.thumb ? 20000 : 35000;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers,
        cache: 'default',
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 404) {
          void removeCachedLoanPhotos(loanNo, [filename]);
        }
        const err = new ApiError('載入照片縮圖失敗', res.status);
        if (res.status === 401 || res.status === 404 || attempt === maxAttempts) {
          throw err;
        }
        lastError = err;
      } else {
        const blob = await res.blob();
        if (blob.size === 0) {
          throw new ApiError('照片內容為空，請重試', 502);
        }
        await putCachedPhotoBlob(loanNo, filename, size ?? blob.size, blob, variant);
        return URL.createObjectURL(blob);
      }
    } catch (err) {
      lastError = err;
      if (err instanceof ApiError && (err.status === 401 || err.status === 404)) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => window.setTimeout(r, 450));
      }
    } finally {
      window.clearTimeout(timer);
    }
  }

  throw lastError instanceof Error ? lastError : new ApiError('網路逾時，載入照片失敗', 0, 'TIMEOUT');
}

/**
 * 使用 XMLHttpRequest 上傳，讓行動網路可以看到真實百分比進度條
 */
export function uploadPhotosApi(params: {
  loanNo: string;
  files: File[];
  category: string;
  note: string;
  onProgress?: (percent: number) => void;
}): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    let url: string;
    try {
      url = buildUrl('/api/upload.php');
    } catch (err) {
      reject(err);
      return;
    }

    const token = getAuthToken();
    const companyPin = getCompanyPin();
    const formData = new FormData();
    formData.append('loan_no', params.loanNo);
    formData.append('category', params.category);
    formData.append('note', params.note);
    for (const file of params.files) {
      formData.append('photos[]', file, file.name);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('X-Auth-Token', token);
    }
    if (companyPin) {
      xhr.setRequestHeader('X-Company-Pin', companyPin);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && params.onProgress) {
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText) as UploadResult & { code?: string };
        if (xhr.status >= 200 && xhr.status < 300 && data.status === 'success') {
          params.onProgress?.(100);
          resolve(data);
        } else {
          reject(new ApiError(data.message || `上傳失敗 (HTTP ${xhr.status})`, xhr.status, data.code));
        }
      } catch {
        reject(new ApiError(`上傳回應異常 (HTTP ${xhr.status})`, xhr.status));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('網路中斷，照片上傳失敗，請確認訊號後重試', 0, 'NETWORK_ERROR'));
    };

    xhr.ontimeout = () => {
      reject(new ApiError('上傳逾時，請減少單次上傳張數或確認網路狀態', 0, 'TIMEOUT'));
    };

    xhr.timeout = 120000; // 2 分鐘逾時保護
    xhr.send(formData);
  });
}

export async function deletePhotosApi(
  loanNo: string,
  filenames: string[]
): Promise<DeletePhotosResult> {
  try {
    const res = await requestJson<DeletePhotosResult>('/api/delete-photos.php', {
      method: 'POST',
      body: {
        loan_no: loanNo,
        filenames,
      },
    });
    await removeCachedLoanPhotos(loanNo, res.deleted.length > 0 ? res.deleted : filenames);
    return res;
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) {
      await removeCachedLoanPhotos(loanNo, filenames);
    }
    throw err;
  }
}

export async function resolvePhotoCheckApi(
  loanNo: string,
  filename: string,
  decision: 'confirm_ok' | 'move_to_anomaly'
): Promise<ResolvePhotoCheckResult> {
  const res = await requestJson<ResolvePhotoCheckResult>('/api/resolve-photo-check.php', {
    method: 'POST',
    body: {
      loan_no: loanNo,
      filename,
      decision,
    },
  });
  if (res.oldFilename && res.filename && res.oldFilename !== res.filename) {
    await moveCachedPhoto(loanNo, res.oldFilename, res.filename);
  }
  return res;
}
