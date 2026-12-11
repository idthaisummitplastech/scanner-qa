/**
 * Lightweight, cross-browser & Android APK (Capacitor WebView) tactile haptic helper.
 * Gracefully no-ops on desktop browsers or devices without Vibration API support.
 */

function canVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function hapticTap(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate(12);
  } catch {
    /* ignore blocked vibration before gesture */
  }
}

export function hapticDodge(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate([16, 22, 16]);
  } catch {
    /* ignore */
  }
}

export function hapticSuccess(): void {
  if (!canVibrate()) return;
  try {
    navigator.vibrate([14, 30, 22]);
  } catch {
    /* ignore */
  }
}
