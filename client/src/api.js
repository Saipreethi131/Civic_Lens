import { clearSession, getSession, notifyUnauthorized } from './session.js';

const KEY = 'civiclens.deviceId';
let memoryId = null; // used if localStorage is blocked

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return `web-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Anonymous per-browser id sent as x-device-id. Never shown to anyone. */
export function deviceId() {
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    memoryId ??= randomId();
    return memoryId;
  }
}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

function messageFrom(data, res) {
  let msg = data?.error || res.statusText || `Request failed (${res.status})`;
  if (Array.isArray(data?.details) && data.details.length) {
    msg += `: ${data.details.map((d) => `${d.field} ${d.message}`).join('; ')}`;
  }
  return msg;
}

/**
 * api('/reports'), api('/reports/CL-ABC234/support', { method: 'POST' }),
 * api('/reports', { method: 'POST', body: formData }). Throws ApiError with the server's message.
 */
export async function api(path, { method = 'GET', body, signal, auth = false } = {}) {
  const headers = { 'x-device-id': deviceId() };
  if (auth) {
    // Only staff calls carry the token; public pages stay anonymous.
    const token = getSession()?.token;
    if (!token) {
      clearSession();
      notifyUnauthorized();
      throw new ApiError('Please sign in.', 401);
    }
    headers.authorization = `Bearer ${token}`;
  }
  let payload = body;
  if (body && !(body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: payload, signal });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    if (auth && res.status === 401) {
      clearSession();
      notifyUnauthorized();
    }
    throw new ApiError(messageFrom(data, res), res.status, data);
  }
  return data;
}
