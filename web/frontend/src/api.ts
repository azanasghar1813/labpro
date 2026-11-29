// API client: base URL from VITE_API_URL, token from localStorage
// (key `auth_token`, as in the original), and the original's error contract:
//   401 on a non-auth call  -> log the user out (all tabs, via storage event)
//   403                    -> navigate to /forbidden
// At startup the app first calls GET /api/v3/Auth/env-url (as the original
// does) and then uses the returned apiUrl for data calls.
export const TOKEN_KEY = 'auth_token';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000';

let apiUrl = `${API_BASE}/api/v2/`;
let envLoaded = false;

export async function loadEnv(): Promise<void> {
  if (envLoaded) return;
  const res = await fetch(`${API_BASE}/api/v3/Auth/env-url`);
  if (!res.ok) throw new Error('Could not reach the API server. Is the backend running?');
  const env = await res.json();
  if (typeof env.apiUrl === 'string' && env.apiUrl) apiUrl = env.apiUrl.endsWith('/') ? env.apiUrl : `${env.apiUrl}/`;
  envLoaded = true;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function logoutEverywhere(): void {
  localStorage.removeItem(TOKEN_KEY);
  // The storage event fires in OTHER tabs; this tab navigates directly.
  if (window.location.pathname !== '/login') window.location.assign('/login');
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  await loadEnv();
  const url = path.startsWith('http') ? path : `${apiUrl}${path.replace(/^\//, '')}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    window.location.assign('/forbidden');
    throw new ApiError(403, 'You do not have permission to do that.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { message?: string }).message || `Request failed (${res.status})`);
  return body as T;
}

// Download a binary file (server-side PDF) with the auth token attached.
// On error the server returns JSON, so read the message from it instead
// of handing the user a corrupt file.
export async function downloadFile(path: string, filename: string): Promise<void> {
  await loadEnv();
  const url = path.startsWith('http') ? path : `${apiUrl}${path.replace(/^\//, '')}`;
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(403, (body as { message?: string }).message || 'You do not have permission to do that.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (body as { message?: string }).message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

// Same as downloadFile, but with a JSON POST body (the Summary export).
export async function downloadPost(path: string, body: unknown, filename: string): Promise<void> {
  await loadEnv();
  const url = path.startsWith('http') ? path : `${apiUrl}${path.replace(/^\//, '')}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, (data as { message?: string }).message || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}

export const api = {
  get: <T,>(path: string) => request<T>(path),
  post: <T,>(path: string, data: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(data) }),
  put: <T,>(path: string, data: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(data) }),
  delete: <T,>(path: string) => request<T>(path, { method: 'DELETE' }),
};

// Multipart upload (signature images, lab logo): FormData, no JSON
// Content-Type — the browser sets the boundary itself.
export async function uploadFile<T>(path: string, form: FormData): Promise<T> {
  await loadEnv();
  const url = path.startsWith('http') ? path : `${apiUrl}${path.replace(/^\//, '')}`;
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { method: 'POST', headers, body: form });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    window.location.assign('/forbidden');
    throw new ApiError(403, 'You do not have permission to do that.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { message?: string }).message || `Upload failed (${res.status})`);
  return body as T;
}

// Auth calls go to /api/v3/Auth/* (not the /api/v2 base), so they bypass
// the versioned data base URL above.
export async function loginRequest(body: {
  userid: string;
  password: string;
  labname: string;
  machineName: string;
  loginType: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await fetch(`${API_BASE}/api/v3/Auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { message?: string }).message || 'Sign in failed.');
  return data as { token: string; user: AuthUser };
}

export interface AuthUser {
  id: number;
  userid: string;
  role: string;
  labId?: number | null;
  mrn?: string | null;
  fullName?: string | null;
  permissions: string[];
}
