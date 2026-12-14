export const NOTIFICATIONS_UPDATED_EVENT = 'qgate:notifications-updated';

/** Dispatch an immediate refresh signal to the Navbar notification bell across pages. */
export function triggerNotificationsRefresh(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
}
