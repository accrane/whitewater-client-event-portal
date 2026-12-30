// Lets a screen tell the bell that something it lists was just dealt with
// (a conversation read), without either importing the other.

const CHANGED = "admin-notifications:changed";

export function announceNotificationsChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

export function onNotificationsChanged(listener: () => void): () => void {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}
