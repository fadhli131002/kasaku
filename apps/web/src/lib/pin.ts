// FR-AUTH-05: Local 6-digit PIN lock stored as salted SHA-256 hash on device

const PIN_KEY_PREFIX = 'kk_pin_lock_v1_';
const LAST_ACTIVE_PREFIX = 'kk_last_active_v1_';
export const INACTIVITY_LOCK_MS = 60 * 1000; // 1 minute per FR-AUTH-05

interface StoredPin {
  salt: string;
  hash: string;
}

async function sha256Hex(input: string): Promise<string> {
  if (window.crypto?.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback for non-secure dev context if subtle unavailable
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function randomSalt(): string {
  const arr = new Uint8Array(16);
  window.crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hasPinLock(userId: string): boolean {
  return localStorage.getItem(PIN_KEY_PREFIX + userId) !== null;
}

export async function setPinLock(userId: string, pin: string): Promise<void> {
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('PIN harus terdiri dari 6 digit angka.');
  }
  const salt = randomSalt();
  const hash = await sha256Hex(`${salt}:${userId}:${pin}`);
  const payload: StoredPin = { salt, hash };
  localStorage.setItem(PIN_KEY_PREFIX + userId, JSON.stringify(payload));
  touchLastActive(userId);
}

export async function verifyPinLock(userId: string, pin: string): Promise<boolean> {
  const raw = localStorage.getItem(PIN_KEY_PREFIX + userId);
  if (!raw) return true;
  try {
    const stored = JSON.parse(raw) as StoredPin;
    const candidate = await sha256Hex(`${stored.salt}:${userId}:${pin}`);
    return candidate === stored.hash;
  } catch {
    return false;
  }
}

export function clearPinLock(userId: string): void {
  localStorage.removeItem(PIN_KEY_PREFIX + userId);
  localStorage.removeItem(LAST_ACTIVE_PREFIX + userId);
}

export function touchLastActive(userId: string): void {
  localStorage.setItem(LAST_ACTIVE_PREFIX + userId, String(Date.now()));
}

export function shouldLockOnResume(userId: string): boolean {
  if (!hasPinLock(userId)) return false;
  const last = Number(localStorage.getItem(LAST_ACTIVE_PREFIX + userId) || '0');
  if (!last) return true;
  return Date.now() - last >= INACTIVITY_LOCK_MS;
}
