/**
 * Tiny wrapper around localStorage for light per-device preferences (language, region format,
 * time zone, "welcome seen"). Every call is guarded: storage can be unavailable or throw in
 * private windows, sandboxed previews or when site data is blocked, and the app must still work.
 */
export function readStored(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value);
  } catch {
    /* ignore: preferences simply will not persist */
  }
}
