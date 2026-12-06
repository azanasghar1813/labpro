// API client: base URL from VITE_API_URL, token from localStorage
// (key `auth_token`, as in the original), and the original's error contract:
//   401 on a non-auth call  -> log the user out (all tabs, via storage event)
//   403                    -> navigate to /forbidden
// Supports automatic Cloud <-> Local Offline Agent (http://127.0.0.1:4001)
// failover when internet is unavailable, and automatic recovery when online.
export const TOKEN_KEY = 'auth_token';

export const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000';
export const LOCAL_AGENT_API = 'http://127.0.0.1:4001';

export type ConnectionMode = 'online' | 'offline-agent' | 'offline-no-agent';

let activeBase = API_BASE;
let apiUrl = `${API_BASE}/api/v2/`;
let envLoaded = false;
let connectionMode: ConnectionMode = 'online';
let recoveryTimer: number | null = null;
const listeners = new Set<(mode: ConnectionMode) => void>();

function setConnectionMode(mode: ConnectionMode): void {
  if (connectionMode === mode) return;
  connectionMode = mode;
  for (const fn of listeners) fn(mode);
  if (mode !== 'online' && recoveryTimer === null && typeof window !== 'undefined') {
    recoveryTimer = window.setInterval(() => {
      void checkCloudRecovery();
    }, 15_000);
  } else if (mode === 'online' && recoveryTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(recoveryTimer);
    recoveryTimer = null;
  }
}

export function getConnectionMode(): ConnectionMode {
  return connectionMode;
}

export function getActiveApiBase(): string {
  return activeBase;
}

export function subscribeConnectionMode(fn: (mode: ConnectionMode) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function probeHealth(baseUrl: string, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal, cache: 'no-store' });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkCloudRecovery(): Promise<boolean> {
  const ok = await probeHealth(API_BASE, 2500);
  if (ok) {
    activeBase = API_BASE;
    apiUrl = `${API_BASE}/api/v2/`;
    envLoaded = false;
    setConnectionMode('online');
    return true;
  }
  return false;
}

async function trySwitchToLocalAgent(): Promise<boolean> {
  if (await probeHealth(LOCAL_AGENT_API, 1500)) {
    activeBase = LOCAL_AGENT_API;
    apiUrl = `${LOCAL_AGENT_API}/api/v2/`;
    envLoaded = true;
    setConnectionMode('offline-agent');
    return true;
  }
  setConnectionMode('offline-no-agent');
  return false;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { void checkCloudRecovery(); });
  window.addEventListener('offline', () => { void trySwitchToLocalAgent(); });
}

let envPromise: Promise<void> | null = null;

export async function loadEnv(): Promise<void> {
  if (envLoaded) return;
  if (envPromise) return envPromise;
  envPromise = (async () => {
    try {
      const res = await fetch(`${activeBase}/api/v3/Auth/env-url`);
      if (!res.ok) throw new Error('Could not reach the API server. Is the backend running?');
      const env = await res.json();
      if (typeof env.apiUrl === 'string' && env.apiUrl) {
        apiUrl = env.apiUrl.endsWith('/') ? env.apiUrl : `${env.apiUrl}/`;
      }
      envLoaded = true;
      if (activeBase === API_BASE) setConnectionMode('online');
    } catch (err) {
      if (activeBase === API_BASE && await trySwitchToLocalAgent()) return;
      throw err;
    } finally {
      envPromise = null;
    }
  })();
  return envPromise;
}

async function fetchWithFailover(path: string, init?: RequestInit): Promise<Response> {
  await loadEnv();
  const method = (init?.method || 'GET').toUpperCase();
  const isSafeMethod = method === 'GET' || method === 'HEAD';
  const buildUrl = (base: string, v2Base: string) =>
    path.startsWith('http') ? path : `${v2Base}${path.replace(/^\//, '')}`;
  try {
    return await fetch(buildUrl(activeBase, apiUrl), init);
  } catch (err) {
    if (isSafeMethod && activeBase === API_BASE && await trySwitchToLocalAgent()) {
      return fetch(buildUrl(LOCAL_AGENT_API, `${LOCAL_AGENT_API}/api/v2/`), init);
    }
    throw err;
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function logoutEverywhere(): void {
  localStorage.removeItem(TOKEN_KEY);
  // The storage event fires in OTHER tabs; this tab navigates directly.
  if (window.location.pathname !== '/login') window.location.assign('/login');
}

export interface AppDiagnosticError {
  id: string;
  kind?: 'error' | 'success';
  screen: string;
  method: string;
  endpoint: string;
  status: number;
  message: string;
  hint?: string | null;
  timestamp: string;
}

const errorListeners = new Set<(err: AppDiagnosticError) => void>();
export function subscribeAppErrors(fn: (err: AppDiagnosticError) => void): () => void {
  errorListeners.add(fn);
  return () => { errorListeners.delete(fn); };
}

function emitSuccess(method: string, endpoint: string, message: string): void {
  if (typeof window === 'undefined' || !message) return;
  const item: AppDiagnosticError = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'success',
    screen: window.location.pathname,
    method: method.toUpperCase(),
    endpoint,
    status: 200,
    message,
    hint: null,
    timestamp: new Date().toISOString(),
  };
  for (const fn of errorListeners) fn(item);
}

function defaultHint(status: number): string {
  if (status === 0) return 'Could not reach the server. Check your internet connection or verify that the backend is online.';
  if (status === 400) return 'Check the required fields or values entered on this screen.';
  if (status === 403) return 'Your account lacks the required permission for this action (check Admin → Operators).';
  if (status === 404) return 'The requested record or API endpoint was not found.';
  if (status >= 500) return 'Server/database error. Check backend logs or run database migrations.';
  return 'Please review the input and try again.';
}

function emitDiagnostic(
  method: string,
  endpoint: string,
  status: number,
  message: string,
  hint?: string | null,
): void {
  if (typeof window === 'undefined') return;
  const item: AppDiagnosticError = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    screen: window.location.pathname,
    method: method.toUpperCase(),
    endpoint,
    status,
    message,
    hint: hint || defaultHint(status),
    timestamp: new Date().toISOString(),
  };
  for (const fn of errorListeners) fn(item);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetchWithFailover(path, { ...init, headers });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Network error reaching server.';
    emitDiagnostic(method, path, 0, msg);
    throw err;
  }
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    const data = await res.json().catch(() => ({}));
    const msg = (data as { message?: string }).message || 'You do not have permission to do that.';
    emitDiagnostic(method, path, 403, msg);
    if (typeof window !== 'undefined') window.location.assign('/forbidden');
    throw new ApiError(403, msg);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const b = body as { message?: string; diagnostic?: { hint?: string | null } };
    const msg = b.message || `Request failed (${res.status})`;
    emitDiagnostic(method, path, res.status, msg, b.diagnostic?.hint);
    throw new ApiError(res.status, msg);
  }
  if (method !== 'GET' && method !== 'HEAD' && (body as { message?: string })?.message) {
    emitSuccess(method, path, String((body as { message?: string }).message));
  }
  return body as T;
}

// Download a binary file (server-side PDF) with the auth token attached.
// On error the server returns JSON, so read the message from it instead
// of handing the user a corrupt file.
export async function downloadFile(path: string, filename: string): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithFailover(path, { headers });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    const data = await res.json().catch(() => ({}));
    if (typeof window !== 'undefined') window.location.assign('/forbidden');
    throw new ApiError(403, (data as { message?: string }).message || 'You do not have permission to do that.');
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
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithFailover(path, { method: 'POST', headers, body: JSON.stringify(body) });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    const data = await res.json().catch(() => ({}));
    if (typeof window !== 'undefined') window.location.assign('/forbidden');
    throw new ApiError(403, (data as { message?: string }).message || 'You do not have permission to do that.');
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
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithFailover(path, { method: 'POST', headers, body: form });
  if (res.status === 401) {
    logoutEverywhere();
    throw new ApiError(401, 'Your session has expired. Please sign in again.');
  }
  if (res.status === 403) {
    const data = await res.json().catch(() => ({}));
    if (typeof window !== 'undefined') window.location.assign('/forbidden');
    throw new ApiError(403, (data as { message?: string }).message || 'You do not have permission to do that.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (body as { message?: string }).message || `Upload failed (${res.status})`);
  return body as T;
}

// Auth calls go to /api/v3/Auth/* (not the /api/v2 base), so they bypass
// the versioned data base URL above, with automatic Local Agent fallback.
export async function loginRequest(body: {
  userid: string;
  password: string;
  labname: string;
  machineName: string;
  loginType: string;
}): Promise<{ token: string; user: AuthUser }> {
  const doPost = (base: string) =>
    fetch(`${base}/api/v3/Auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  let res: Response;
  try {
    res = await doPost(activeBase);
  } catch (err) {
    if (activeBase === API_BASE && await trySwitchToLocalAgent()) {
      res = await doPost(LOCAL_AGENT_API);
    } else {
      throw err;
    }
  }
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
