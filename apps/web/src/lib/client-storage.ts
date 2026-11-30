/** Browser storage is optional, including in restricted/private WebViews. */
export function readPreference(key: string): string | null {
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export function writePreference(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch { /* The current page still works when persistence is unavailable. */ }
}
