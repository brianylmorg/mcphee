"use client";

import { useEffect, useRef, useState } from "react";
import { Moon, Sun } from "lucide-react";

import { StorybookDay, StorybookNight } from "@/components/StorybookArt";
import { napHint } from "@/lib/sleep-windows";
import type { NapHint } from "@/lib/sleep-windows";
import type { NapTarget } from "@/lib/nap-target";
import { formatElapsedDuration } from "@/lib/elapsed-time";
import { formatClock } from "@/lib/utils";

type SleepState = "awake" | "sleeping";

type SleepStateControlProps = {
  state: SleepState;
  elapsedLabel?: string;
  since?: number | null;
  disabled: boolean;
  compact?: boolean;
  onSelect: (state: SleepState) => void;
  /** Inputs for the live nap-zone hint while awake; the control supplies "now" each tick. */
  napHintInput?: Omit<Parameters<typeof napHint>[0], "now"> | null;
  /** While asleep in a daytime nap: how long to aim for so the day ends inside the age guide. */
  napTarget?: NapTarget | null;
  /** While asleep at night: the night plan's next bottle, e.g. "01:00 bottle · 120 ml". */
  nightTarget?: string | null;
};

const SCENES = {
  awake: { label: "Awake", cta: "Wake up", Icon: Sun, Art: StorybookDay },
  sleeping: { label: "Sleeping", cta: "Sleep", Icon: Moon, Art: StorybookNight },
} as const;

/** Where a scene panel sits in the carousel track. */
type Role = "current" | "peek" | "entering" | "leaving" | "parked";

/** How long the sweep takes; the parked scene then glides back in as the peek. */
const SLIDE_MS = 1000;

function formatElapsed(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Countdown text: "25m" or "1h 54m", rounded up so it never reads 0m early. */
function countdown(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

/** Compact length: "35m", "1h15". */
function shortDuration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}

/**
 * The nap target under the sleeping timer, kept short so it stays left of the
 * sleeping kid in the art ("Aim 1h05–2h00 · by 13:18"), plus a full sentence
 * for screen readers.
 */
export function napTargetCopy(target: NapTarget, since: number): { text: string; spoken: string } {
  if (target.kind === "done") return { text: "Nap max reached", spoken: "Today's naps have reached the daytime maximum for his age." };
  const wakeBy = formatClock(since + target.toMs);
  if (target.bedtimeCapped && target.toMs <= 0) return { text: "Wake now · bedtime", spoken: "Wake him now to keep his usual bedtime." };
  if (target.bedtimeCapped) return { text: `Wake by ${wakeBy} · bedtime`, spoken: `Wake him by ${wakeBy} to keep his usual bedtime.` };
  if (target.fromMs <= 0) {
    return { text: `Up to ${shortDuration(target.toMs)} · by ${wakeBy}`, spoken: `Today's minimum is met. Nap up to ${shortDuration(target.toMs)}, waking by ${wakeBy}.` };
  }
  const length = target.fromMs === target.toMs ? shortDuration(target.toMs) : `${shortDuration(target.fromMs)}–${shortDuration(target.toMs)}`;
  if (target.behind) {
    return { text: `Aim ${length} · short day`, spoken: `Aim for ${length}, waking by ${wakeBy}. Today will likely end under ${shortDuration(target.minMs)} of naps.` };
  }
  return { text: `Aim ${length} · by ${wakeBy}`, spoken: `Aim for a ${length} nap, waking between ${formatClock(since + target.fromMs)} and ${wakeBy}, to end the day inside his age guide.` };
}

function hintCopy(hint: NapHint): { text: string; detail: string } {
  const ordinal = hint.index === 1 ? "1st" : hint.index === 2 ? "2nd" : hint.index === 3 ? "3rd" : `${hint.index}th`;
  const from = formatElapsedDuration(hint.fromMs) ?? "";
  const to = formatElapsedDuration(hint.toMs) ?? "";
  const median = hint.medianMs == null ? "" : formatElapsedDuration(hint.medianMs) ?? "";
  const nap = hint.leadsTo === "nap";
  let text = hint.status === "before" ? `${nap ? "Nap" : "Bed"} in ${countdown(hint.untilMs)}`
    : hint.status === "in" ? (nap ? "Nap time" : "Bedtime")
      : (nap ? "Past nap time" : "Past bedtime");
  if (hint.source === "sick" && hint.status === "before") text = `Sick · ${text}`;
  const detail = hint.source === "own"
    ? `${ordinal} wake window. Usually ${nap ? "naps" : "goes to bed"} after ${from}–${to}, typically ${median}. From the last 14 days, sick days left out.`
    : hint.source === "sick"
      ? `${ordinal} wake window. On sick days he usually naps after ${from}–${to}, typically ${median}.`
      : `Age guide: ${from}–${to} awake before a nap. Not enough of his own data yet.`;
  return { text, detail };
}

function rolesFor(current: SleepState, otherRole: Role, currentRole: Role = "current"): Record<SleepState, Role> {
  return current === "awake"
    ? { awake: currentRole, sleeping: otherRole }
    : { sleeping: currentRole, awake: otherRole };
}

/**
 * Sleep / awake control as an endless carousel. The current state's painted
 * scene fills the control; the other scene peeks in on the right through a
 * soft gradient with its call to action. Choosing it slides everything left:
 * the chosen scene takes the stage and the scene just left comes back round
 * from the right as the new peek, so the carousel always moves leftwards.
 */
export function SleepStateControl({ state, since = null, elapsedLabel, disabled, compact = false, onSelect, napHintInput = null, napTarget = null, nightTarget = null }: SleepStateControlProps) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const [roles, setRoles] = useState<Record<SleepState, Role>>(() => rolesFor(state, "peek"));
  const previous = useRef(state);
  useEffect(() => {
    if (previous.current === state) return;
    previous.current = state;
    // 1. sweep: the chosen scene glides in over the old one with a feathered
    //    watercolour edge while the old one fades away beneath it.
    setRoles(rolesFor(state, "leaving", "entering"));
    // 2. park the old scene off to the right without animating, 3. glide it in as the peek.
    let frame = 0;
    const timer = window.setTimeout(() => {
      setRoles(rolesFor(state, "parked"));
      frame = window.requestAnimationFrame(() => {
        frame = window.requestAnimationFrame(() => setRoles(rolesFor(state, "peek")));
      });
    }, SLIDE_MS);
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  }, [state]);

  const elapsed = elapsedLabel ?? (since == null ? "Not timed yet" : formatElapsed(Math.max(0, now - since)));
  const untimed = since == null && elapsedLabel == null;
  const hint = napHintInput ? napHint({ ...napHintInput, now }) : null;
  const hintText = state === "awake" && hint ? (({ text, detail }) => text + ". " + detail)(hintCopy(hint)) : null;
  // Expected nap or bedtime window as clock times, shown only for his own (or sick-day)
  // zones, like the nap push. The age guide stays a screen-reader hint.
  const awakeSince = napHintInput?.current?.awakeSince;
  const zoneClock = state === "awake" && hint && hint.source !== "age" && awakeSince != null
    ? (([from, to]) => `${hint.leadsTo === "bedtime" ? "Bed" : "Nap"} ${from === to ? `~${from}` : `${from}–${to}`}`)(
      [formatClock(awakeSince + hint.fromMs), formatClock(awakeSince + hint.toMs)])
    : null;
  const targetCopy = state === "sleeping" && napTarget && since != null ? napTargetCopy(napTarget, since) : null;
  const underTimer = zoneClock ?? targetCopy?.text ?? (state === "sleeping" ? nightTarget : null) ?? null;

  return (
    <div
      data-compact={compact}
      data-state={state}
      role="group"
      aria-label="Sleep state"
      className={"sleep-toggle relative isolate min-w-0 overflow-hidden rounded-xl border border-border shadow-inner " + (compact ? "h-20" : "h-[6.25rem]")}
    >
      {(["awake", "sleeping"] as const).map((scene) => {
        const { label, Icon, Art } = SCENES[scene];
        const role = roles[scene];
        return (
          <div key={scene} data-scene={scene} data-role={role} className="sleep-panel absolute inset-0">
            <span aria-hidden="true" className="sleep-scene"><Art /></span>
            {scene === state ? (
              <div className="sleep-status relative z-10 flex h-full items-center px-3" aria-live="polite">
                <div className="sleep-status-backing rounded-2xl px-3 py-1.5">
                  <p className="flex items-center gap-1.5 text-base font-semibold">
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                    {/* The nap hint has no visible label: the timer glows in his nap zone
                        and pulses once past it (see .sleep-elapsed[data-nap-status]).
                        The words are for screen readers. */}
                    {hintText ? <span className="sr-only">{". " + hintText}</span> : null}
                  </p>
                  <p
                    data-nap-status={scene === "awake" && hint && hint.status !== "before" ? hint.status : undefined}
                    className={"sleep-elapsed font-display font-semibold tabular-nums " + (untimed ? "mt-0.5 text-sm" : compact ? "text-[1.75rem] leading-8" : "text-[2.4rem] leading-[2.75rem]")}
                  >
                    {elapsed}
                  </p>
                  {underTimer ? <p className={"sleep-zone-clock -mt-0.5 pl-0.5 whitespace-nowrap text-[11px] font-medium leading-3 tabular-nums " + (state === "sleeping" ? "opacity-90" : "opacity-75")}>{targetCopy ? <><span aria-hidden="true">{targetCopy.text}</span><span className="sr-only">{targetCopy.spoken}</span></> : underTimer}</p> : null}
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
      {/* The next state's call to action: plain text on the art, centred on the
          seam so it straddles both scenes. Its strip is the tap target. */}
      {(() => {
        const next: SleepState = state === "awake" ? "sleeping" : "awake";
        const { label, cta, Icon } = SCENES[next];
        const settled = roles[next] === "peek";
        return (
          <button
            type="button"
            data-target={next}
            aria-label={"Set state to " + label}
            disabled={disabled || !settled}
            onClick={() => onSelect(next)}
            className={"sleep-next-cta absolute inset-y-0 right-0 z-20 flex w-[26%] flex-col items-center justify-center gap-0.5 text-sm font-bold disabled:cursor-default " + (settled ? "opacity-100" : "opacity-0")}
          >
            <Icon aria-hidden="true" className="h-5 w-5" />
            <span className="whitespace-nowrap">{cta}</span>
          </button>
        );
      })()}
    </div>
  );
}
