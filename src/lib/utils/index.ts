import { formatElapsedSince } from "../elapsed-time";

const sgtTimeFormatter = new Intl.DateTimeFormat("en-SG", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Singapore",
  hourCycle: "h23",
});

const sgtDateFormatter = new Intl.DateTimeFormat("en-SG", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "Asia/Singapore",
});

export function generateId(): string {
  return Math.random().toString(36).substring(2, 15) +
    Math.random().toString(36).substring(2, 15);
}

export function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function formatAge(birthDate: number | null, { compact = false }: { compact?: boolean } = {}): string {
  if (!birthDate) return "";
  const now = Date.now();
  const diffMs = now - birthDate;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return "Day 1";
  if (diffDays < 7) return `Day ${diffDays + 1}`;

  // Compact units ("6 mo 3 wk") fit the dashboard header beside the cottage.
  const unit = (count: number, long: string, short: string) =>
    compact ? `${count} ${short}` : `${count} ${long}${count > 1 ? "s" : ""}`;
  const weeks = Math.floor(diffDays / 7);
  const remainDays = diffDays % 7;

  if (diffDays < 90) {
    if (remainDays === 0) return unit(weeks, "week", "wk");
    return `${unit(weeks, "week", "wk")} ${unit(remainDays, "day", "d")}`;
  }

  const months = Math.floor(diffDays / 30);
  const remainWeeks = Math.floor((diffDays % 30) / 7);
  if (remainWeeks === 0) return unit(months, "month", "mo");
  return `${unit(months, "month", "mo")} ${unit(remainWeeks, "week", "wk")}`;
}

export function timeSince(timestamp: number, now = Date.now()): string {
  return formatElapsedSince(timestamp, now) ?? "";
}

export function formatTime(timestamp: number): string {
  const parts = sgtTimeFormatter.formatToParts(new Date(timestamp));
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "00";
  return `${part("hour")}:${part("minute")} hrs`;
}

/** "14:20" in Singapore time, without the "hrs" suffix, for compact ranges. */
export function formatClock(timestamp: number): string {
  return formatTime(timestamp).replace(/ hrs$/, "");
}

export function formatDate(timestamp: number): string {
  return sgtDateFormatter.format(new Date(timestamp));
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function formatMl(value: number): string {
  return `${value} ml`;
}

export function formatWeight(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)} kg`;
  }
  return `${value} g`;
}

export function formatLength(value: number): string {
  if (value >= 10) {
    return `${(value / 10).toFixed(1)} cm`;
  }
  return `${value} mm`;
}
