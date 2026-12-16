let csrfToken = '';
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function portalPath(path: string) {
  return `${basePath}${path.startsWith('/') ? path : `/${path}`}`;
}

function apiPath(path: string) {
  return portalPath(path.startsWith('/api/') ? path : `/api${path}`);
}

export async function csrf(): Promise<string> {
  const response = await fetch(apiPath('/auth/csrf'), { credentials: 'include' });
  if (!response.ok) throw new Error('Could not start a secure session.');
  csrfToken = (await response.json() as { csrfToken: string }).csrfToken;
  return csrfToken;
}

/// Turns a failed API answer into one clear sentence (plus a list of the fields to fix), so every
/// screen that shows `error.message` explains what went wrong and what to do next.
type ApiErrorBody = { error?: { code?: string; message?: string; details?: { field: string; message: string }[] }; requestId?: string };
const STATUS_MESSAGES: Record<number, string> = {
  401: 'Your session has ended. Please sign in again.',
  403: 'You do not have permission to do that.',
  404: 'That item could not be found. It may have been removed.',
  409: 'This item changed or is at a different stage. Refresh the page and try again.',
  413: 'The file is too large.',
  429: 'Too many attempts. Please wait a few minutes and try again.',
};
/// Fired when the API says this account must change its password first (an Admin reset it while
/// the person was signed in). The shell listens and swaps to the change-password screen.
export const PASSWORD_CHANGE_EVENT = 'portal:password-change-required';

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => null) as ApiErrorBody | null;
  if (body?.error?.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event(PASSWORD_CHANGE_EVENT));
  let message = body?.error?.message ?? STATUS_MESSAGES[response.status]
    ?? (response.status >= 500 ? 'The portal had a problem on its side. Please try again in a moment.' : fallback);
  const details = (body?.error?.details ?? []).map((detail) => detail.message).filter((text) => text !== message);
  if (details.length) message += '\n' + details.map((text) => '• ' + text).join('\n');
  if (response.status >= 500 && body?.requestId) message += '\nReference: ' + body.requestId;
  return new Error(message);
}

/// fetch() throws when the server cannot be reached at all; say so plainly.
async function send(path: string, init: RequestInit): Promise<Response> {
  try { return await fetch(apiPath(path), { ...init, credentials: 'include' }); }
  catch { throw new Error('Could not reach the portal. Check your network connection and try again.'); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase())) {
    if (!csrfToken) await csrf();
    headers.set('X-CSRF-Token', csrfToken);
  }
  const response = await send(path, { ...init, headers });
  if (!response.ok) throw await readApiError(response, `Request failed (${response.status}).`);
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

/// Downloads a file the portal builds on the fly, such as the card PDF, and hands it to the
/// browser's own save dialog. A failed call still returns the portal's error message.
export async function apiDownload(path: string, init: RequestInit = {}, filename = 'download.pdf'): Promise<void> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!['GET', 'HEAD'].includes((init.method ?? 'GET').toUpperCase())) {
    if (!csrfToken) await csrf();
    headers.set('X-CSRF-Token', csrfToken);
  }
  const response = await send(path, { ...init, headers });
  if (!response.ok) throw await readApiError(response, `Could not build the file (${response.status}).`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/// `allowedDepartmentIds` is a Coordinator's ticked checklist; empty means their home department only.
export type PortalUser = { id: number; name: string; email: string; role: string; departmentId: number | null; allowedDepartmentIds?: number[]; mustChangePassword?: boolean };

export async function login(email: string, password: string) {
  await csrf();
  const result = await api<{ user: PortalUser; csrfToken: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  csrfToken = result.csrfToken;
  return result.user;
}

/// The signed-in person changes their own password. Other sessions of the account are signed out.
export async function changePassword(currentPassword: string, newPassword: string) {
  return api<{ user: PortalUser }>('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) });
}

export async function logout() { await api('/auth/logout', { method: 'POST', body: '{}' }); }
