import { formatBlipDuration, type NightBlipSummary } from "@/lib/sleep-blips";

type Props = { nights: NightBlipSummary[] };

function headline(nights: NightBlipSummary[]): string | null {
  const completed = nights.filter((night) => night.endedAt != null);
  if (completed.length === 0) return null;
  const average = (rows: NightBlipSummary[]) => rows.reduce((sum, night) => sum + night.feedCount, 0) / rows.length;
  const format = (value: number) => value.toFixed(1);
  if (completed.length < 6) {
    return completed.length === 1
      ? `Last night: ${completed[0].feedCount} ${completed[0].feedCount === 1 ? "feed" : "feeds"}.`
      : `Last ${completed.length} nights: ${format(average(completed))} feeds a night.`;
  }
  const recent = average(completed.slice(0, 3));
  const previous = average(completed.slice(3, 6));
  const direction = recent < previous ? "down from" : recent > previous ? "up from" : "same as";
  return `Last 3 nights: ${format(recent)} feeds a night, ${direction} ${format(previous)}.`;
}

function nightLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

function NightRow({ night }: { night: NightBlipSummary }) {
  const details = [
    night.longestStretchMs > 0 ? `longest ${formatBlipDuration(night.longestStretchMs)} asleep` : null,
    night.blipCount > 0 && night.selfSettled > 0 ? `${night.selfSettled} settled himself` : null,
    night.blipCount > 0 && night.settledByUs > 0 ? `${night.settledByUs} by us` : null,
    night.blipCount > 0 && night.becameWake > 0 ? `${night.becameWake} woke` : null,
    night.wakeCount > 0 ? `${night.wakeCount} ${night.wakeCount === 1 ? "wake" : "wakes"}` : null,
  ].filter((part): part is string => part !== null);
  const count = `${night.feedCount} ${night.feedCount === 1 ? "feed" : "feeds"}${night.feedMl > 0 ? ` · ${night.feedMl} ml` : ""}`;
  return <div className="grid grid-cols-[auto_1fr] items-start gap-3 border-b border-border/60 py-1.5 last:border-b-0">
    <dt className="whitespace-nowrap text-warm-brown">{nightLabel(night.date)}{night.endedAt == null ? " · tonight" : ""}</dt>
    <dd className="text-right tabular-nums">{count}{details.length ? <div className="text-xs text-muted">{details.map((part, index) => <span key={part}>{index ? " · " : ""}<span className="whitespace-nowrap">{part}</span></span>)}</div> : null}</dd>
  </div>;
}

export function NightBlipsSummary({ nights }: Props) {
  const summary = headline(nights);
  return <div className="text-sm">
    <h3 className="text-sm font-semibold text-warm-brown">Night feeds</h3>
    {nights.length === 0 ? <p className="mt-1 text-xs text-muted">No nights logged yet.</p> : <>
      {summary ? <p className="mt-1 text-xs text-muted">{summary}</p> : null}
      <dl className="mt-2">{nights.map((night) => <NightRow key={night.date} night={night} />)}</dl>
      <ul className="mt-2 list-disc pl-4 text-xs text-muted">
        <li>A night is every sleep from 18:00 to 07:00.</li>
        <li>A feed counts from 30 minutes after bedtime until the morning wake.</li>
        <li>Longest asleep is the longest stretch with no feed and no wake.</li>
      </ul>
    </>}
  </div>;
}
