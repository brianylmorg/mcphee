"use client";

import { Plus, X } from "lucide-react";
import type { MedicationPrescriptionDraftInput } from "@/lib/medication-entry";
import { MAX_SCHEDULE_SLOTS, scheduleDoseSummary, sortSlots, type ScheduleSlot } from "@/lib/medication-schedule";

const NEXT_TIME_GAP_HOURS = 4;

function nextSuggestedTime(slots: readonly ScheduleSlot[]): string {
  const last = sortSlots(slots).at(-1)?.time;
  if (!last) return "08:00";
  const hour = Math.min(23, Number(last.slice(0, 2)) + NEXT_TIME_GAP_HOURS);
  return `${String(hour).padStart(2, "0")}:${last.slice(3)}`;
}

/** Keeps the saved summary dose in step with the per-time doses. */
function withSlots<T extends MedicationPrescriptionDraftInput>(draft: T, slots: ScheduleSlot[]): T {
  return { ...draft, scheduleTimes: slots, asNeeded: false, doseText: scheduleDoseSummary(slots) };
}

export function enableScheduleTimes<T extends MedicationPrescriptionDraftInput>(draft: T): T {
  return withSlots(draft, [{ time: "08:00", dose: draft.doseText.trim() }]);
}

export function disableScheduleTimes<T extends MedicationPrescriptionDraftInput>(draft: T): T {
  const first = draft.scheduleTimes?.[0]?.dose ?? draft.doseText;
  return { ...draft, scheduleTimes: null, doseText: first };
}

/** Set times, each with its own dose (e.g. a nebuliser that alternates what goes in). */
export default function MedicationTimesFields<T extends MedicationPrescriptionDraftInput>({
  draft,
  onChange,
  disabled,
}: {
  draft: T;
  onChange: (draft: T) => void;
  disabled?: boolean;
}) {
  const slots = draft.scheduleTimes ?? [];
  const update = (index: number, patch: Partial<ScheduleSlot>) =>
    onChange(withSlots(draft, slots.map((slot, slotIndex) => (slotIndex === index ? { ...slot, ...patch } : slot))));
  return (
    <div className="mt-3 space-y-3">
      {slots.map((slot, index) => (
        <div key={index} className="grid grid-cols-[8.5rem_1fr_auto] items-end gap-x-2 gap-y-1">
          <label className="text-xs font-medium text-warm-brown-light">
            Time
            <input
              type="time"
              disabled={disabled}
              value={slot.time}
              onChange={(event) => update(index, { time: event.target.value })}
              aria-label={`Time ${index + 1}`}
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-2 py-2 text-base tabular-nums text-warm-brown outline-none focus:border-accent-strong disabled:opacity-60"
            />
          </label>
          <label className="col-span-3 row-start-2 min-w-0 text-xs font-medium text-warm-brown-light">
            Dose
            <input
              disabled={disabled}
              value={slot.dose}
              maxLength={120}
              onChange={(event) => update(index, { dose: event.target.value })}
              aria-label={`Dose at time ${index + 1}`}
              placeholder="e.g. Atrovent 1 ml + saline 2 ml"
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown outline-none focus:border-accent-strong disabled:opacity-60"
            />
          </label>
          {slots.length > 1 && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(withSlots(draft, slots.filter((_, slotIndex) => slotIndex !== index)))}
              aria-label={`Remove time ${slot.time || index + 1}`}
              className="hit-44 col-start-3 row-start-1 mb-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-50"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      {slots.length < MAX_SCHEDULE_SLOTS && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(withSlots(draft, [...slots, { time: nextSuggestedTime(slots), dose: slots.at(-1)?.dose ?? "" }]))}
          className="inline-flex min-h-9 items-center gap-1 px-1 text-xs font-semibold text-accent-strong disabled:opacity-50"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />Add time
        </button>
      )}
    </div>
  );
}
