// Anonymous per-device identifier, generated once and persisted in localStorage.
// Used to group conversations by device for analytics and the admin transcript
// viewer. No PII — just a random UUID.

const STORAGE_KEY = "nha-chat-device-id";

export function getDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    let id = localStorage.getItem(STORAGE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    return "";
  }
}
