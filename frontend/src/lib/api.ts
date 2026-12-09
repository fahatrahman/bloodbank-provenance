// Blood Bank Provenance System - CSE464 Term Project
// frontend/src/lib/api.ts
// API client (fetch with the session cookie) and TanStack Query hooks.
// The database's own error messages (ORA-20xxx) come back as { error } and
// are shown to the user as they are.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../components/Toast';

const BASE = (import.meta.env.VITE_API_URL ?? '') + '/api';

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(BASE + path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('bb:signed-out'));
    const message = (data as { error?: string } | null)?.error ?? `The server answered ${res.status}`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T = { ok: boolean }>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T = { ok: boolean }>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
};

/** Read from the API; pass null to wait (for example until something is chosen). */
export function useApi<T>(path: string | null, refetchInterval?: number) {
  return useQuery<T>({
    queryKey: [path],
    queryFn: () => api.get<T>(path!),
    enabled: path !== null,
    refetchInterval,
  });
}

/** Run an action; on success every list is reloaded (the database may have cascaded). */
export function useAction<B = void, R = unknown>(fn: (body: B) => Promise<R>, success?: string | ((r: R) => string)) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation<R, Error, B>({
    mutationFn: fn,
    onSuccess: (r) => {
      qc.invalidateQueries();
      if (success) toast.ok(typeof success === 'function' ? success(r) : success);
    },
    onError: (e) => toast.error(e.message),
  });
}

/** For <input type="datetime-local">: local time -> ISO with offset, and back */
export const toIso = (local: string) => new Date(local).toISOString();
export const toLocalInput = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

const dhaka = { timeZone: 'Asia/Dhaka' } as const;
export function fmt(v: string | null | undefined, withSeconds = false): string {
  if (!v) return '-';
  // 12-hour clock: 08 Dec 2026, 7:16 PM
  return new Date(v).toLocaleString('en-GB', {
    ...dhaka, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined, hour12: true,
  }).replace(/\b(am|pm)\b/, (m) => m.toUpperCase());
}
export function fmtDate(v: string | null | undefined): string {
  if (!v) return '-';
  return new Date(v).toLocaleDateString('en-GB', { ...dhaka, day: '2-digit', month: 'short', year: 'numeric' });
}
