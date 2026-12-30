// Staff session: the JWT lives in sessionStorage only (cleared when the tab closes).
const KEY = 'civiclens.staff';
let memory = null; // fallback if sessionStorage is blocked
let handler = null;

export function getSession() {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s?.token && s?.staff) return s;
    }
  } catch {
    /* blocked or corrupt: fall back to memory */
  }
  return memory;
}

export function setSession(session) {
  memory = session;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* memory only */
  }
}

export function clearSession() {
  memory = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The staff page registers here so any 401 from an authenticated call sends it back to login. */
export function onUnauthorized(fn) {
  handler = fn;
  return () => {
    if (handler === fn) handler = null;
  };
}
export const notifyUnauthorized = () => handler?.();
