// Compact relative-time helper for admin UI. Returns strings like
// "just now" / "3m ago" / "2h ago" / "yesterday" / "3d ago" / "Mar 18".
// Longer than a few weeks falls back to a localized short date.

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function timeAgo(input: string | number | Date, now: Date = new Date()): string {
  const then = input instanceof Date ? input : new Date(input);
  const delta = now.getTime() - then.getTime();

  if (delta < 45 * 1000) return "just now";
  if (delta < HOUR) return `${Math.round(delta / MINUTE)}m ago`;
  if (delta < DAY) return `${Math.round(delta / HOUR)}h ago`;

  // Calendar-day aware "yesterday"
  const thenMidnight = new Date(then.getFullYear(), then.getMonth(), then.getDate()).getTime();
  const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayDiff = Math.round((nowMidnight - thenMidnight) / DAY);
  if (dayDiff === 1) return "yesterday";
  if (dayDiff < 7) return `${dayDiff}d ago`;

  // Older than a week — show short date; include year if different.
  const sameYear = then.getFullYear() === now.getFullYear();
  return then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function formatDuration(fromISO: string, toISO: string): string {
  const ms = new Date(toISO).getTime() - new Date(fromISO).getTime();
  if (!isFinite(ms) || ms < 0) return "—";
  if (ms < MINUTE) return `${Math.round(ms / 1000)}s`;
  const totalMinutes = Math.floor(ms / MINUTE);
  const seconds = Math.floor((ms % MINUTE) / 1000);
  if (totalMinutes < 60) return seconds ? `${totalMinutes}m ${seconds}s` : `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

export function formatAbsolute(input: string | number | Date): string {
  const d = input instanceof Date ? input : new Date(input);
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
