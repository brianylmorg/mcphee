"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Droplets, Pencil, Plus, RotateCcw, Thermometer, Trash2, X } from "lucide-react";
import { formatElapsedSince } from "@/lib/elapsed-time";
import { formatDate, formatTime } from "@/lib/utils";
import { sgtDateKey } from "@/lib/milk-volumes";
import LatestEntriesDisclosure from "@/components/LatestEntriesDisclosure";
import { MEDICATION_COLLAPSE_FROM, medicationSummary } from "@/lib/medication-summary";
import {
  identifyMedicationPrescriptionDraft,
  medicationSchedulePayload,
  medicationScheduleValidationError,
  type MedicationPrescriptionDraftInput,
} from "@/lib/medication-entry";
import { nextScheduledDose } from "@/lib/medication-schedule";
import { MAX_COURSE_DAYS, medicationCourse, medicationCourseLabel } from "@/lib/medication-course";
import MedicationTimesFields, { disableScheduleTimes, enableScheduleTimes } from "@/components/MedicationTimesFields";
import type { SickBaselinePreview, SickDiaperSummary, SickDose, SickEpisode, SickMedication, SickModeResponse } from "@/lib/sick-mode";
import { baselineFromSickDays } from "@/lib/sick-mode";
import { mutateSickMode, parseSgtDateTime, sgtDateTimeInput } from "@/lib/sick-mode-client";

const MAX_MANUAL_BASELINE_ML = 10_000;
const DIAPER_HISTORY_COUNT = 3;
// Bounds shared with the sick-mode API so the browser never offers a value the
// server would reject (1 minute minimum, one week maximum).
const MIN_INTERVAL_HOURS = "0.016666666666666666";
const MAX_INTERVAL_HOURS = "168";

/** Pee/poo text shared by the collapsed diaper summary and its history rows. */
function diaperContentsLabel(diaper: SickDiaperSummary): string {
  const pee = diaper.peeUnits == null
    ? "Pee not recorded"
    : diaper.peeUnits > 0
      ? `${diaper.peeUnits} pee ${diaper.peeUnits === 1 ? "unit" : "units"}`
      : "No pee";
  const poop = diaper.poop && diaper.poop !== "no" ? `Poo ${diaper.poop}` : "";
  return [pee, poop].filter(Boolean).join(" · ");
}

type MedicationDraft = MedicationPrescriptionDraftInput & {
  key: string;
};

type Props = {
  babyId: string;
  data: SickModeResponse | null;
  isStale?: boolean;
  display?: "dashboard" | "controls";
  onRefresh: () => Promise<void> | void;
  onLogActivity?: (type: "temperature" | "diaper") => void;
  onLogMedication?: (medicationId?: string) => void;
  onAddMedication?: (drafts?: MedicationPrescriptionDraftInput[], episodeId?: string) => void;
};

const EMPTY_MEDICATION = (): MedicationDraft => {
  const draft = identifyMedicationPrescriptionDraft({
    name: "",
    doseText: "",
    asNeeded: true,
    minIntervalHours: "",
    maxIntervalHours: "",
    courseDays: "",
  });
  return { ...draft, key: draft.requestId };
};

function numericOrUndefined(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/**
 * A blank row may be dropped from onboarding only while every field is still
 * untouched. Entering an interval or unchecking As needed counts as intent, so
 * that partially filled row must be carried forward (and validated) instead of
 * being silently discarded.
 */
export function isUntouchedMedicationDraft(draft: MedicationPrescriptionDraftInput): boolean {
  return !draft.name.trim()
    && !draft.doseText.trim()
    && !draft.minIntervalHours.trim()
    && !draft.maxIntervalHours.trim()
    && !(draft.courseDays ?? "").trim()
    && draft.asNeeded;
}

/**
 * One phrase for a medication's entered interval. Scheduled medications read as
 * a cadence ("Every 6h"), a single value when min equals max, and keep the range
 * when they differ. As-needed intervals keep the "Entered interval" wording.
 */
export function medicationIntervalText(medication: {
  asNeeded: boolean;
  minIntervalHours: number | null;
  maxIntervalHours: number | null;
}): string | null {
  const min = medication.minIntervalHours;
  const max = medication.maxIntervalHours;
  if (min == null && max == null) return null;
  const prefix = medication.asNeeded ? "Entered interval" : "Every";
  if (min != null && max != null && min !== max) return `${prefix} ${min}–${max}h`;
  return `${prefix} ${min ?? max}h`;
}

export function buildOnboardingMedicationAddPayload({
  babyId,
  episodeId,
  medication,
}: {
  babyId: string;
  episodeId: string;
  medication: MedicationPrescriptionDraftInput;
}): Record<string, unknown> {
  const requestId = medication.requestId?.trim();
  if (!requestId) throw new Error("Medication add request identity is missing");
  return {
    action: "addMedication",
    babyId,
    episodeId,
    requestId,
    name: medication.name.trim(),
    ...medicationSchedulePayload(medication),
  };
}

export function isSickModeConflict(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return candidate.status === 409 && candidate.code === code;
}

export type ResumeEligibility =
  | { eligible: true }
  | { eligible: false; reason: "not-archived" | "active-episode" | "overlap" };

/**
 * An ended episode can be reopened only when no other episode would end up
 * sharing the recovered span: any episode still active (endedAt == null) or
 * ending after this candidate began overlaps the continuous sick mode that a
 * resume would create. Earlier, fully preceding episodes are fine.
 */
export function evaluateResumeEligibility(
  candidate: SickEpisode,
  episodes: SickEpisode[],
): ResumeEligibility {
  if (candidate.endedAt == null) return { eligible: false, reason: "not-archived" };
  const others = episodes.filter((episode) => episode.id !== candidate.id);
  if (others.some((episode) => episode.endedAt == null)) return { eligible: false, reason: "active-episode" };
  if (others.some((episode) => episode.endedAt != null && episode.endedAt > candidate.startedAt)) {
    return { eligible: false, reason: "overlap" };
  }
  return { eligible: true };
}

export function resumeEligibilityMessage(eligibility: ResumeEligibility): string | null {
  if (eligibility.eligible) return null;
  if (eligibility.reason === "not-archived") return "Only ended episodes can be resumed.";
  if (eligibility.reason === "active-episode") return "Can’t resume while another sick-mode episode is active.";
  return "Can’t resume: a later episode would overlap this one.";
}

/**
 * Captures the archived episode's frozen start/end so the server can both
 * reopen the same episode idempotently and reject a stale capture.
 */
export function buildResumePayload({
  babyId,
  episode,
}: {
  babyId: string;
  episode: SickEpisode;
}): Record<string, unknown> {
  if (episode.endedAt == null) throw new Error("Only an ended episode can be resumed.");
  return {
    action: "resume",
    babyId,
    episodeId: episode.id,
    expectedStartedAt: episode.startedAt,
    expectedEndedAt: episode.endedAt,
  };
}

/** A failed attempt's frozen episode, retained so a retry reuses the exact capture. */
export type ResumeCapture = { episodeId: string; episode: SickEpisode };

/**
 * Retries must build from the snapshot that produced the failed payload: a
 * background refresh can change endedAt, and substituting it would silently
 * reopen a different span than the caregiver confirmed.
 */
export function selectResumeCapture(
  rendered: SickEpisode,
  capture: ResumeCapture | null,
): { episode: SickEpisode; reusedCapture: boolean } {
  if (capture && capture.episodeId === rendered.id) return { episode: capture.episode, reusedCapture: true };
  return { episode: rendered, reusedCapture: false };
}

export function buildMedicationUpdatePayload({
  babyId,
  episodeId,
  medicationId,
  expectedRevision,
  draft,
}: {
  babyId: string;
  episodeId: string;
  medicationId: string;
  expectedRevision: number;
  draft: MedicationDraft;
}): Record<string, unknown> {
  return {
    action: "updateMedication",
    babyId,
    episodeId,
    medicationId,
    expectedRevision,
    name: draft.name.trim(),
    ...medicationSchedulePayload(draft),
  };
}

export function buildUpdateStartPayload({
  babyId,
  episodeId,
  expectedStartedAt,
  startedAt,
  baselineKind,
  manualBaseline,
  confirmIncomplete,
}: {
  babyId: string;
  episodeId: string;
  expectedStartedAt: number;
  startedAt: number;
  baselineKind: "calculated" | "manual";
  manualBaseline?: string;
  confirmIncomplete?: boolean;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    action: "updateStart",
    babyId,
    episodeId,
    startedAt,
    expectedStartedAt,
  };
  // Same Singapore day keeps the frozen snapshot, and a manual baseline keeps its amount and label.
  if (baselineKind === "manual" || sgtDateKey(expectedStartedAt) === sgtDateKey(startedAt)) return payload;
  const manual = manualBaseline?.trim() ?? "";
  if (manual) payload.manualBaselineMl = Number(manual);
  else payload.confirmIncomplete = confirmIncomplete === true;
  return payload;
}

export function MedicationFields({
  draft,
  onChange,
  onRemove,
  suggestions,
  removable,
}: {
  draft: MedicationDraft;
  onChange: (draft: MedicationDraft) => void;
  onRemove?: () => void;
  suggestions: string[];
  removable?: boolean;
}) {
  const scheduled = !draft.asNeeded;
  const setTimes = draft.scheduleTimes != null;
  const scheduleError = medicationScheduleValidationError(draft);
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <div className="flex items-start gap-2">
        <label className="min-w-0 flex-1 text-xs font-medium text-warm-brown-light">
          Medication name
          <input
            value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            list={`sick-medication-suggestions-${draft.key}`}
            placeholder="e.g. Paracetamol"
            className="mt-1 min-h-9 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown outline-none focus:border-accent-strong"
          />
        </label>
        {removable && onRemove && (
          <button type="button" onClick={onRemove} aria-label="Remove medication" className="hit-44 mt-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger">
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
      </div>
      {!setTimes && <label className="mt-3 block text-xs font-medium text-warm-brown-light">
        Prescribed dose
        <input
          value={draft.doseText}
          onChange={(event) => onChange({ ...draft, doseText: event.target.value })}
          placeholder="e.g. 3.5ml"
          className="mt-1 min-h-9 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown outline-none focus:border-accent-strong"
        />
      </label>}
      <label className="mt-3 flex min-h-9 items-center gap-2 text-sm text-warm-brown">
        <input type="checkbox" checked={draft.asNeeded} onChange={(event) => onChange(event.target.checked ? { ...disableScheduleTimes(draft), asNeeded: true } : { ...draft, asNeeded: false })} className="h-5 w-5 rounded border-border text-terracotta-dark" />
        As needed
      </label>
      {!draft.asNeeded && <label className="flex min-h-9 items-center gap-2 text-sm text-warm-brown">
        <input type="checkbox" checked={setTimes} onChange={(event) => onChange(event.target.checked ? enableScheduleTimes(draft) : disableScheduleTimes(draft))} className="h-5 w-5 rounded border-border text-terracotta-dark" />
        At set times, each with its own dose
      </label>}
      {setTimes ? <MedicationTimesFields draft={draft} onChange={onChange} /> : <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="text-xs font-medium text-warm-brown-light">
          {scheduled ? "Every (hours)" : "Earliest interval (hours, optional)"}
          <input type="number" required={scheduled} min={MIN_INTERVAL_HOURS} max={MAX_INTERVAL_HOURS} step="any" inputMode="decimal" value={draft.minIntervalHours} onChange={(event) => onChange({ ...draft, minIntervalHours: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base tabular-nums text-warm-brown outline-none focus:border-accent-strong" />
        </label>
        <label className="text-xs font-medium text-warm-brown-light">
          Latest interval (hours, optional)
          <input type="number" min={MIN_INTERVAL_HOURS} max={MAX_INTERVAL_HOURS} step="any" inputMode="decimal" value={draft.maxIntervalHours} onChange={(event) => onChange({ ...draft, maxIntervalHours: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base tabular-nums text-warm-brown outline-none focus:border-accent-strong" />
        </label>
      </div>}
      <label className="mt-3 block text-xs font-medium text-warm-brown-light">
        Course length (days, optional)
        <input type="number" min={1} max={MAX_COURSE_DAYS} step={1} inputMode="numeric" value={draft.courseDays ?? ""} onChange={(event) => onChange({ ...draft, courseDays: event.target.value })} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base tabular-nums text-warm-brown outline-none focus:border-accent-strong" />
      </label>
      {scheduleError && <p role="alert" className="mt-1 text-xs leading-snug text-danger">{scheduleError}</p>}
      <datalist id={`sick-medication-suggestions-${draft.key}`}>
        {suggestions.map((name) => <option key={name} value={name} />)}
      </datalist>
    </div>
  );
}

function DoseHistory({
  babyId,
  episodeId,
  medication,
  busy,
  onBusy,
  onChanged,
}: {
  babyId: string;
  episodeId: string;
  medication: SickMedication;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onChanged: () => Promise<void> | void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingMedication, setEditingMedication] = useState(false);
  const [medicationEditRevision, setMedicationEditRevision] = useState(medication.revision);
  const [medicationDraft, setMedicationDraft] = useState<MedicationDraft>(() => ({
    key: medication.id,
    name: medication.name,
    doseText: medication.doseText,
    asNeeded: medication.asNeeded,
    minIntervalHours: medication.minIntervalHours == null ? "" : String(medication.minIntervalHours),
    maxIntervalHours: medication.maxIntervalHours == null ? "" : String(medication.maxIntervalHours),
    scheduleTimes: medication.scheduleTimes ?? null,
    courseDays: medication.courseDays == null ? "" : String(medication.courseDays),
  }));
  const doses = Array.isArray(medication.doses) ? medication.doses : [];
  const intervalText = medicationIntervalText(medication);
  const nextSlot = medication.scheduleTimes?.length
    ? nextScheduledDose(medication.scheduleTimes, medication.latestDose?.givenAt ?? null, medication.createdAt, Date.now())
    : null;

  useEffect(() => {
    if (editingMedication) return;
    setMedicationDraft({
      key: medication.id,
      name: medication.name,
      doseText: medication.doseText,
      asNeeded: medication.asNeeded,
      minIntervalHours: medication.minIntervalHours == null ? "" : String(medication.minIntervalHours),
      maxIntervalHours: medication.maxIntervalHours == null ? "" : String(medication.maxIntervalHours),
      scheduleTimes: medication.scheduleTimes ?? null,
      courseDays: medication.courseDays == null ? "" : String(medication.courseDays),
    });
    setMedicationEditRevision(medication.revision);
  }, [medication.scheduleTimes, medication.courseDays, editingMedication, medication.asNeeded, medication.doseText, medication.id, medication.maxIntervalHours, medication.minIntervalHours, medication.name, medication.revision]);

  const reportError = async (error: unknown) => {
    await onChanged();
    const status = (error as { status?: number }).status;
    alert(status === 409
      ? "This medication changed on another device. The latest details have been loaded."
      : error instanceof Error ? error.message : "Could not update the dose.");
  };

  const saveDose = async (dose: SickDose, nextTime: string, nextText: string, expectedRevision: number) => {
    const timestamp = parseSgtDateTime(nextTime);
    if (timestamp == null || !nextText.trim() || busy) return;
    onBusy(true);
    try {
      await mutateSickMode({ action: "updateDose", babyId, episodeId, medicationId: medication.id, doseId: dose.id, expectedRevision, givenAt: timestamp, doseText: nextText.trim() });
      setEditingId(null);
      await onChanged();
    } catch (error) {
      if (isSickModeConflict(error, "STALE_DOSE")) {
        setEditingId(null);
      }
      await reportError(error);
    } finally {
      onBusy(false);
    }
  };

  const deleteDose = async (dose: SickDose) => {
    if (busy || !confirm("Delete this recorded dose?")) return;
    onBusy(true);
    try {
      await mutateSickMode({ action: "deleteDose", babyId, episodeId, medicationId: medication.id, doseId: dose.id, expectedRevision: dose.revision });
      await onChanged();
    } catch (error) {
      await reportError(error);
    } finally {
      onBusy(false);
    }
  };

  const updateMedication = async () => {
    if (!medicationDraft.name.trim() || !medicationDraft.doseText.trim() || medicationScheduleValidationError(medicationDraft) || busy) return;
    onBusy(true);
    try {
      await mutateSickMode(buildMedicationUpdatePayload({
        babyId,
        episodeId,
        medicationId: medication.id,
        expectedRevision: medicationEditRevision,
        draft: medicationDraft,
      }));
      setEditingMedication(false);
      await onChanged();
    } catch (error) {
      if (isSickModeConflict(error, "STALE_MEDICATION")) {
        setEditingMedication(false);
      }
      await reportError(error);
    } finally {
      onBusy(false);
    }
  };

  const removeMedication = async () => {
    if (busy || !confirm(`Remove ${medication.name}? It leaves the health card and stops reminders. Doses already logged stay in the diary.`)) return;
    onBusy(true);
    try {
      await mutateSickMode({ action: "removeMedication", babyId, episodeId, medicationId: medication.id, expectedRevision: medicationEditRevision });
      setEditingMedication(false);
      await onChanged();
    } catch (error) {
      if (isSickModeConflict(error, "STALE_MEDICATION")) {
        setEditingMedication(false);
      }
      await reportError(error);
    } finally {
      onBusy(false);
    }
  };

  const beginMedicationEdit = () => {
    setMedicationDraft({
      key: medication.id,
      name: medication.name,
      doseText: medication.doseText,
      asNeeded: medication.asNeeded,
      minIntervalHours: medication.minIntervalHours == null ? "" : String(medication.minIntervalHours),
      maxIntervalHours: medication.maxIntervalHours == null ? "" : String(medication.maxIntervalHours),
      scheduleTimes: medication.scheduleTimes ?? null,
      courseDays: medication.courseDays == null ? "" : String(medication.courseDays),
    });
    setMedicationEditRevision(medication.revision);
    setEditingMedication(true);
  };

  return (
    <div className="mt-1 space-y-2 pb-1 pl-3">
      <div className="flex items-start justify-between gap-2">
        {medication.scheduleTimes?.length ? (
          <ul className="medication-prescription min-w-0 text-muted" aria-label={`Set times for ${medication.name}`}>
            {medication.scheduleTimes.map((slot) => <li key={slot.time}><span className="font-semibold tabular-nums text-warm-brown">{slot.time}</span> · {slot.dose}</li>)}
          </ul>
        ) : (
          <p className="medication-prescription min-w-0 text-muted">
            Prescribed dose: {medication.doseText}
            {intervalText ? ` · ${intervalText}` : ""}
          </p>
        )}
        <button type="button" disabled={busy} onClick={() => editingMedication ? setEditingMedication(false) : beginMedicationEdit()} className="hit-44 min-h-8 shrink-0 px-2 text-xs font-semibold text-accent-strong disabled:opacity-50">{editingMedication ? "Cancel" : "Edit"}</button>
      </div>
      {editingMedication && (
        <div className="rounded-lg bg-cream/60 p-2">
          <MedicationFields draft={medicationDraft} onChange={setMedicationDraft} suggestions={[]} />
          <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" onClick={updateMedication} disabled={busy || !medicationDraft.name.trim() || !medicationDraft.doseText.trim() || medicationScheduleValidationError(medicationDraft) != null} className="min-h-9 rounded-lg bg-terracotta-dark px-4 text-sm font-semibold text-on-accent disabled:opacity-50">Save medication</button>
          <button type="button" onClick={removeMedication} disabled={busy} className="min-h-9 rounded-lg border border-border px-4 text-sm font-semibold text-danger disabled:opacity-50">Remove medication</button>
          </div>
        </div>
      )}
      {nextSlot && (
        <p className="text-xs text-muted">Next: {nextSlot.time} · {nextSlot.dose}</p>
      )}
      {!medication.scheduleTimes?.length && medication.latestDose && medication.minIntervalHours != null && (
        <p className="text-xs text-muted">
          Entered next window: {formatTime(medication.latestDose.givenAt + medication.minIntervalHours * 60 * 60 * 1000)}
          {medication.maxIntervalHours != null && medication.maxIntervalHours !== medication.minIntervalHours ? `–${formatTime(medication.latestDose.givenAt + medication.maxIntervalHours * 60 * 60 * 1000)}` : ""}. This is not a safe-to-dose recommendation.
        </p>
      )}
      {doses.length > 0 && (
        <div className="space-y-0.5">
          <p className="medication-dose-history text-[12px] font-semibold uppercase tracking-[0.12em] text-muted">Dose history</p>
          {doses.map((dose) => (
            <DoseHistoryRow key={dose.id} dose={dose} editing={editingId === dose.id} disabled={busy} onEdit={() => setEditingId(dose.id)} onCancel={() => setEditingId(null)} onSave={(time, text, expectedRevision) => saveDose(dose, time, text, expectedRevision)} onDelete={() => deleteDose(dose)} />
          ))}
        </div>
      )}
    </div>
  );
}

function DoseHistoryRow({ dose, editing, disabled, onEdit, onCancel, onSave, onDelete }: { dose: SickDose; editing: boolean; disabled: boolean; onEdit: () => void; onCancel: () => void; onSave: (time: string, text: string, expectedRevision: number) => void; onDelete: () => void }) {
  const [time, setTime] = useState(() => sgtDateTimeInput(dose.givenAt));
  const [text, setText] = useState(dose.doseText);
  const [editRevision, setEditRevision] = useState(dose.revision);

  useEffect(() => {
    if (editing) return;
    setTime(sgtDateTimeInput(dose.givenAt));
    setText(dose.doseText);
    setEditRevision(dose.revision);
  }, [dose.givenAt, dose.doseText, dose.revision, editing]);

  const beginEdit = () => {
    setTime(sgtDateTimeInput(dose.givenAt));
    setText(dose.doseText);
    setEditRevision(dose.revision);
    onEdit();
  };

  if (editing) {
    return (
      <div className="rounded-lg bg-cream/70 p-2">
        <div className="grid gap-2 sm:grid-cols-2"><input aria-label="Edit dose time" type="datetime-local" value={time} onChange={(event) => setTime(event.target.value)} className="min-h-11 rounded-lg border border-border bg-surface px-2 py-2 text-sm" /><input aria-label="Edit dose amount" value={text} onChange={(event) => setText(event.target.value)} className="min-h-11 rounded-lg border border-border bg-surface px-3 py-2 text-sm" /></div>
        <div className="mt-2 flex gap-2"><button type="button" disabled={disabled} onClick={() => onSave(time, text, editRevision)} className="min-h-9 rounded-lg bg-terracotta-dark px-3 text-sm font-semibold text-on-accent">Save</button><button type="button" onClick={onCancel} className="min-h-9 rounded-lg border border-border px-3 text-sm font-semibold text-warm-brown">Cancel</button></div>
      </div>
    );
  }

  return (
    <div className="medication-history-row flex items-center gap-3 py-1">
      <p className="min-w-0 flex-1 text-warm-brown"><span className="medication-history-meta font-semibold tabular-nums">{formatDate(dose.givenAt)} · {formatTime(dose.givenAt)}</span> · {dose.doseText}{dose.givenBy && <span className="medication-history-meta block break-words text-muted">Given by {dose.givenBy}</span>}</p>
      <button type="button" disabled={disabled} onClick={beginEdit} className="hit-44 min-h-8 px-2 text-xs font-semibold text-accent-strong disabled:opacity-50">Edit</button>
      <button type="button" disabled={disabled} onClick={onDelete} aria-label="Delete recorded dose" className="hit-44 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-danger/10 hover:text-danger disabled:opacity-50"><Trash2 aria-hidden="true" className="h-4 w-4" /></button>
    </div>
  );
}

function MedicationRow({ babyId, episodeId, medication, now, busy, onBusy, onChanged, onLog }: { babyId: string; episodeId: string; medication: SickMedication; now: number; busy: boolean; onBusy: (busy: boolean) => void; onChanged: () => Promise<void> | void; onLog?: (medicationId?: string) => void }) {
  const latest = medication.latestDose;
  const medicationSchedule = medicationIntervalText(medication);
  const course = medicationCourse(medication, medication.doses, now);
  const courseLabel = medicationCourseLabel(course);
  const rowNext = !course?.finished && medication.scheduleTimes?.length
    ? nextScheduledDose(medication.scheduleTimes, latest?.givenAt ?? null, medication.createdAt, now)
    : null;
  const [expanded, setExpanded] = useState(false);
    return (
    <div data-medication-row={medication.id} className="py-1.5">
      <div className="flex min-h-6 items-center gap-1">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
          <button type="button" aria-label={`Log ${medication.name}`} disabled={busy || !onLog} onClick={() => onLog?.(medication.id)} className="medication-name health-log-action min-h-6 min-w-0 max-w-full break-words text-left font-semibold leading-snug text-accent-strong underline-offset-4 hover:underline disabled:opacity-50">{medication.name}</button>
          <span className="medication-schedule min-w-0 max-w-full break-words text-[11px] font-normal text-muted">{courseLabel && <span className="medication-course whitespace-nowrap font-semibold tabular-nums text-warm-brown">{courseLabel}</span>}{courseLabel && " · "}{rowNext ? `${medication.scheduleTimes!.length}× daily · next ${rowNext.time}` : [medication.doseText, medication.asNeeded ? "As needed" : medicationSchedule].filter(Boolean).join(" · ")}</span>
        </div>
        <button type="button" aria-label={`Dose history for ${medication.name}`} aria-expanded={expanded} aria-controls={`medication-history-${medication.id}`} onClick={() => setExpanded(value => !value)} className="medication-row-control flex min-h-6 min-w-8 shrink-0 items-center gap-1 rounded-lg px-1 text-right text-xs text-muted">
          <span aria-label={latest ? `Last given ${formatTime(latest.givenAt)}, ${formatElapsedSince(latest.givenAt, now)}` : "No doses logged"} className="medication-last-dose font-semibold tabular-nums">{latest ? <><span>{formatTime(latest.givenAt).replace(/ hrs$/, "")}</span><span aria-hidden="true" className="medication-dose-separator"> · </span><span className="medication-dose-elapsed">{formatElapsedSince(latest.givenAt, now)}</span></> : "No doses logged"}</span>
          <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div id={`medication-history-${medication.id}`} hidden={!expanded}><DoseHistory babyId={babyId} episodeId={episodeId} medication={medication} busy={busy} onBusy={onBusy} onChanged={onChanged} /></div>
    </div>
  );
}

type ResumeOutcome =
  | { status: "resumed" }
  | { status: "cancelled" }
  | { status: "blocked" }
  | { status: "stale" }
  | { status: "overlap" }
  | { status: "error"; message: string };

function EpisodeArchive({
  babyId,
  data,
  busy,
  isStale,
  startFlowOpen,
  onResume,
  onRefresh,
}: {
  babyId: string;
  data: SickModeResponse;
  busy: boolean;
  isStale: boolean;
  startFlowOpen: boolean;
  onResume: (episode: SickEpisode, options?: { skipConfirm?: boolean }) => Promise<ResumeOutcome>;
  onRefresh: () => Promise<void> | void;
}) {
  const archived = data.episodes.filter((episode) => episode.endedAt != null);
  // The active episode may or may not also appear in `episodes`; fold it in so
  // overlap/eligibility checks always see the full picture.
  const allEpisodes = useMemo(() => {
    const list = [...data.episodes];
    const active = data.activeEpisode;
    if (active && !list.some((episode) => episode.id === active.id)) list.push(active);
    return list;
  }, [data.episodes, data.activeEpisode]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedData, setSelectedData] = useState<SickModeResponse | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resumeFeedback, setResumeFeedback] = useState<{ episodeId: string; kind: "conflict" | "retry" | "committed"; message: string } | null>(null);
  const [resumeCapture, setResumeCapture] = useState<ResumeCapture | null>(null);
  const [resumingId, setResumingId] = useState<string | null>(null);
  if (archived.length === 0) return null;

  // A failed refresh callback must never reject an unhandled event promise.
  const refreshQuietly = () => {
    void Promise.resolve().then(onRefresh).catch(() => {});
  };

  const runResume = async (episode: SickEpisode, skipConfirm: boolean) => {
    if (busy || isStale) return;
    setResumeFeedback(null);
    setResumingId(episode.id);
    try {
      const outcome = await onResume(episode, { skipConfirm });
      if (outcome.status === "stale") {
        // A 409 means the capture is out of date: drop it so a later attempt
        // confirms the latest state instead of replaying the old snapshot.
        setResumeCapture(null);
        setResumeFeedback({ episodeId: episode.id, kind: "conflict", message: "This episode changed on another device or is no longer ended. Refresh to review the latest details." });
      } else if (outcome.status === "overlap") {
        setResumeCapture(null);
        setResumeFeedback({ episodeId: episode.id, kind: "conflict", message: "Another sick-mode episode now overlaps this time. Refresh to review the latest details." });
      } else if (outcome.status === "resumed") {
        // The mutation committed; only a refresh may be pending.
        setResumeCapture(null);
        setResumeFeedback({ episodeId: episode.id, kind: "committed", message: "Episode resumed. Refresh to load the latest details." });
      } else if (outcome.status === "error") {
        setResumeCapture({ episodeId: episode.id, episode });
        setResumeFeedback({ episodeId: episode.id, kind: "retry", message: outcome.message });
      } else {
        setResumeCapture(null);
      }
    } finally {
      setResumingId(null);
    }
  };

  // The main CTA reuses a captured snapshot when retry feedback is on screen,
  // so a background refresh cannot swap in fresh timestamps.
  const resumeFromPrimary = (episode: SickEpisode) => {
    const { episode: source, reusedCapture } = selectResumeCapture(episode, resumeCapture);
    void runResume(source, reusedCapture);
  };

  const toggleEpisode = async (episodeId: string) => {
    if (selectedId === episodeId) {
      setSelectedId(null);
      setSelectedData(null);
      setError(null);
      return;
    }
    setSelectedId(episodeId);
    setSelectedData(null);
    setError(null);
    setLoadingId(episodeId);
    try {
      const response = await fetch(`/api/sick-mode?babyId=${encodeURIComponent(babyId)}&episodeId=${encodeURIComponent(episodeId)}`, { cache: "no-store" });
      const next = await response.json().catch(() => null) as SickModeResponse | null;
      if (!response.ok || !next) throw new Error(next?.error || "Could not load this episode.");
      setSelectedData(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load this episode.");
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <details className="mt-4 border-t border-border/70 pt-2">
      <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-warm-brown [&::-webkit-details-marker]:hidden">
        Past sick-mode episodes
        <ChevronDown aria-hidden="true" className="h-4 w-4 text-muted" />
      </summary>
      <div className="divide-y divide-border/60">
        {archived.map((episode) => {
          const eligibility = evaluateResumeEligibility(episode, allEpisodes);
          const feedback = resumeFeedback?.episodeId === episode.id ? resumeFeedback : null;
          return (
          <div key={episode.id} className="py-1 text-xs leading-relaxed text-muted">
            <button type="button" aria-expanded={selectedId === episode.id} onClick={() => void toggleEpisode(episode.id)} className="flex min-h-9 w-full items-center justify-between gap-3 py-2 text-left">
              <span><span className="font-semibold tabular-nums text-warm-brown">{formatDate(episode.startedAt)} · {formatTime(episode.startedAt)}</span><span className="block">Ended {episode.endedAt == null ? "—" : `${formatDate(episode.endedAt)} · ${formatTime(episode.endedAt)}`}</span></span>
              <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 transition-transform ${selectedId === episode.id ? "rotate-180" : ""}`} />
            </button>
            {eligibility.eligible ? (
              startFlowOpen ? (
                <p className="pb-2 text-[11px] leading-relaxed text-muted">Finish or cancel starting a new episode before resuming this one.</p>
              ) : feedback?.kind === "committed" ? (
                <div className="pb-2">
                  <p role="status" className="text-[11px] leading-relaxed text-muted">{feedback.message}</p>
                  <button type="button" disabled={busy} onClick={refreshQuietly} className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-warm-brown disabled:opacity-50">Refresh</button>
                </div>
              ) : (
                <div className="pb-2">
                  <button type="button" disabled={busy || isStale} onClick={() => resumeFromPrimary(episode)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-terracotta/30 bg-terracotta/10 px-3 text-xs font-semibold text-accent-strong disabled:opacity-50">
                    <RotateCcw aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    {resumingId === episode.id ? "Resuming…" : "Resume episode"}
                  </button>
                  <p className="mt-1 text-[11px] leading-relaxed text-muted">Reopens this same episode and treats the time since it ended as continuous sick mode. Medications and recorded doses are kept.</p>
                  {feedback && (
                    <p role="alert" className="mt-1 text-[11px] leading-relaxed text-danger">
                      {feedback.message}
                      {feedback.kind === "retry" && (
                        <> <button type="button" disabled={busy || isStale} onClick={() => { if (resumeCapture?.episodeId === episode.id) void runResume(resumeCapture.episode, true); }} className="font-semibold text-accent-strong underline-offset-4 hover:underline disabled:opacity-50">Try again</button></>
                      )}
                      {feedback.kind === "conflict" && (
                        <> <button type="button" disabled={busy || isStale} onClick={refreshQuietly} className="font-semibold text-accent-strong underline-offset-4 hover:underline disabled:opacity-50">Refresh</button></>
                      )}
                    </p>
                  )}
                </div>
              )
            ) : (
              <p className="pb-2 text-[11px] leading-relaxed text-muted">{resumeEligibilityMessage(eligibility)}</p>
            )}
            {selectedId === episode.id && (
              <div className="pb-3 pl-3">
                <p>Usual daily intake used: {episode.baselineDailyMl} ml · {episode.baselineKind === "manual" ? "manual" : `${episode.baselineAvailableDayCount}/7 ${baselineFromSickDays(episode.baselineSourceDays) ? "sick" : "logged"} days`}</p>
                {loadingId === episode.id && <p className="mt-2">Loading medication history…</p>}
                {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
                {selectedData?.archivedEpisode?.id === episode.id && (
                  selectedData.archivedMedications.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {selectedData.archivedMedications.map((medication) => (
                        <div key={medication.id} className="rounded-lg bg-cream/70 p-2">
                          <p className="break-words font-semibold text-warm-brown">{medication.name}{medication.asNeeded ? " · As needed" : ""}</p>
                          <p>Prescribed dose: {medication.doseText}</p>
                          {medication.doses.length > 0 ? medication.doses.map((dose) => (
                            <p key={dose.id} className="mt-1 tabular-nums">{formatDate(dose.givenAt)} · {formatTime(dose.givenAt)} · {dose.doseText}{dose.givenBy ? ` · ${dose.givenBy}` : ""}</p>
                          )) : <p className="mt-1">No doses logged</p>}
                        </div>
                      ))}
                    </div>
                  ) : <p className="mt-2">No medications recorded for this episode.</p>
                )}
              </div>
            )}
          </div>
          );
        })}
      </div>
    </details>
  );
}

function SickModeStartEditor({
  babyId,
  episode: liveEpisode,
  now,
  disabled,
  busy,
  onBusy,
  onClose,
  onRefresh,
}: {
  babyId: string;
  episode: SickEpisode;
  now: number;
  disabled: boolean;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
}) {
  // Freeze the whole opened episode so reference/baseline decisions survive background refreshes.
  const [episode] = useState(liveEpisode);
  const episodeId = episode.id;
  const expectedStartedAt = episode.startedAt;
  const snapshotDate = useMemo(() => sgtDateKey(episode.startedAt), [episode.startedAt]);
  const initialInput = useMemo(() => sgtDateTimeInput(episode.startedAt, true), [episode.startedAt]);
  const [value, setValue] = useState(initialInput);
  const [confirmIncomplete, setConfirmIncomplete] = useState(false);
  const [manualBaseline, setManualBaseline] = useState("");
  const [preview, setPreview] = useState<SickBaselinePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const lastReferenceDate = useRef<string | null>(snapshotDate);

  const proposed = parseSgtDateTime(value);
  const proposedDate = proposed == null ? null : sgtDateKey(proposed);
  const sameDate = proposedDate != null && proposedDate === snapshotDate;
  const manualRetained = episode.baselineKind === "manual";

  useEffect(() => {
    if (lastReferenceDate.current === proposedDate) return;
    lastReferenceDate.current = proposedDate;
    setConfirmIncomplete(false);
    setManualBaseline("");
  }, [proposedDate]);

  useEffect(() => {
    const target = parseSgtDateTime(value);
    const targetDate = target == null ? null : sgtDateKey(target);
    if (target == null || targetDate === snapshotDate) {
      setPreview(null);
      setPreviewLoading(false);
      setPreviewError(false);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setPreview(null);
    setPreviewLoading(true);
    setPreviewError(false);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const url = `/api/sick-mode?babyId=${encodeURIComponent(babyId)}&startedAt=${target}&editingEpisodeId=${encodeURIComponent(episodeId)}`;
          const response = await fetch(url, { cache: "no-store", signal: controller.signal });
          const next = await response.json().catch(() => null) as SickModeResponse | null;
          if (!active) return;
          if (!response.ok || !next?.schemaReady || !next.baselinePreview) throw new Error("preview");
          setPreview(next.baselinePreview);
          setPreviewError(false);
        } catch {
          if (!active || controller.signal.aborted) return;
          setPreview(null);
          setPreviewError(true);
        } finally {
          if (active) setPreviewLoading(false);
        }
      })();
    }, 250);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
    // retryNonce intentionally re-runs the same fetch after a failed preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, snapshotDate, babyId, episodeId, retryNonce]);

  // A preview only counts for the exact start value it was computed from.
  const readyPreview = preview != null && proposed != null && preview.startedAt === proposed ? preview : null;
  const manualInputRaw = manualBaseline.trim();
  const manualInputProvided = manualInputRaw !== "";
  const manualInputValue = Number(manualInputRaw);
  const manualInputValid = manualInputProvided && Number.isFinite(manualInputValue) && manualInputValue > 0 && manualInputValue <= MAX_MANUAL_BASELINE_ML;
  const effectiveDailyMl = manualInputValid ? Math.round(manualInputValue * 100) / 100 : readyPreview?.medianDailyMl ?? null;

  let baselineBlocked = !sameDate && readyPreview == null;
  if (!sameDate && !manualRetained) {
    if (readyPreview == null) baselineBlocked = true;
    else if (manualInputProvided) baselineBlocked = !manualInputValid;
    else if (readyPreview.requiresManualBaseline) baselineBlocked = true;
    else if (readyPreview.requiresIncompleteConfirmation && !confirmIncomplete) baselineBlocked = true;
  }
  const valid = proposed != null && proposed <= now;
  // Compare to the stored start at whole-second precision so the second field's formatting never matters.
  const unchanged = proposed != null && Math.floor(proposed / 1000) === Math.floor(expectedStartedAt / 1000);
  const canSave = !disabled && !busy && valid && !unchanged && !previewLoading && !previewError && !baselineBlocked;

  const save = async () => {
    if (!canSave || proposed == null) return;
    onBusy(true);
    try {
      await mutateSickMode(buildUpdateStartPayload({
        babyId,
        episodeId,
        expectedStartedAt,
        startedAt: proposed,
        baselineKind: episode.baselineKind,
        manualBaseline,
        confirmIncomplete,
      }));
      onClose();
      // The mutation already committed; a failed refresh must not surface as a failed save.
      try { await onRefresh(); } catch {}
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (isSickModeConflict(error, "EPISODE_OVERLAP")) {
        alert(error instanceof Error ? error.message : "That time overlaps another sick-mode episode.");
      } else if (status === 409 || status === 404) {
        // Stale, ended, or replaced episode: refresh and require reopening from the latest snapshot.
        onClose();
        try { await onRefresh(); } catch {}
        alert(error instanceof Error ? error.message : "Sick mode changed on another device. The latest details have been loaded.");
      } else {
        alert(error instanceof Error ? error.message : "Could not update the sick-mode start time.");
      }
    } finally {
      onBusy(false);
    }
  };

  return (
    <div className="mt-2 rounded-lg border border-border bg-surface p-3">
      <label className="block text-xs font-medium text-warm-brown-light">
        Sick mode start time
        <input type="datetime-local" step={1} value={value} onChange={(event) => setValue(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown" />
      </label>
      <div className="mt-3 rounded-lg bg-cream/70 p-3 text-xs leading-relaxed text-muted">
        {sameDate ? (
          <>
            <p className="font-semibold text-warm-brown">Usual daily intake: {episode.baselineDailyMl} ml</p>
            <p className="mt-1">50% full-day threshold: {episode.baselineDailyMl / 2} ml. Moving within the same day keeps this episode’s frozen baseline.</p>
          </>
        ) : previewLoading ? (
          <p role="status">Checking usual daily intake for this date…</p>
        ) : previewError ? (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-danger">Couldn’t check the baseline for this date.</p>
            <button type="button" onClick={() => setRetryNonce((count) => count + 1)} className="min-h-9 shrink-0 rounded-lg border border-border px-3 text-sm font-semibold text-warm-brown">Retry</button>
          </div>
        ) : manualRetained ? (
          <>
            <p className="font-semibold text-warm-brown">Manual usual daily intake retained: {episode.baselineDailyMl} ml</p>
            <p className="mt-1">50% full-day threshold: {episode.baselineDailyMl / 2} ml. Manually entered daily intake stays the same; changing the date updates which days count as sick.</p>
          </>
        ) : readyPreview ? (
          <>
            <p className="font-semibold text-warm-brown">Usual daily intake: {effectiveDailyMl != null ? `${effectiveDailyMl} ml` : "Not enough history"}</p>
            <p className="mt-1">50% full-day threshold: {effectiveDailyMl != null ? `${effectiveDailyMl / 2} ml` : "—"}. {readyPreview.fromSickDays ? `Based on ${readyPreview.availableDayCount} sick days before the new start, because none of the 7 days before it were well days.` : `Based on ${readyPreview.availableDayCount} of 7 completed days before the new start.`} Unlogged days are not counted as zero.</p>
            {readyPreview.requiresIncompleteConfirmation && (
              <label className="mt-2 flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmIncomplete} onChange={(event) => setConfirmIncomplete(event.target.checked)} className="h-5 w-5 rounded border-border" />Use this incomplete baseline</label>
            )}
            {(readyPreview.requiresManualBaseline || readyPreview.requiresIncompleteConfirmation) && (
              <label className="mt-2 block font-medium text-warm-brown-light">Or set usual daily intake manually<input type="number" min="1" inputMode="numeric" value={manualBaseline} onChange={(event) => setManualBaseline(event.target.value)} placeholder="ml per full day" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown" /></label>
            )}
          </>
        ) : null}
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={save} disabled={!canSave} className="min-h-9 rounded-lg bg-terracotta-dark px-4 text-sm font-semibold text-on-accent disabled:opacity-50">{busy ? "Saving…" : "Save start time"}</button>
        <button type="button" onClick={onClose} disabled={busy} className="min-h-9 rounded-lg border border-border px-4 text-sm font-semibold text-warm-brown disabled:opacity-50">Cancel</button>
      </div>
    </div>
  );
}

export default function SickModePanel({ babyId, data, isStale = false, display = "dashboard", onRefresh, onLogActivity, onLogMedication, onAddMedication }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [showStart, setShowStart] = useState(false);
  const [editingStart, setEditingStart] = useState(false);
  const [startedAtInput, setStartedAtInput] = useState(() => sgtDateTimeInput());
  const [preview, setPreview] = useState(data?.baselinePreview ?? null);
  const [confirmIncomplete, setConfirmIncomplete] = useState(false);
  const [manualBaseline, setManualBaseline] = useState("");
  const [medicationDrafts, setMedicationDrafts] = useState<MedicationDraft[]>([EMPTY_MEDICATION()]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = window.setInterval(tick, 30_000);
    const refresh = () => document.visibilityState === "visible" && tick();
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", tick); document.removeEventListener("visibilitychange", refresh); };
  }, []);

  const suggestions = useMemo(() => Array.isArray(data?.medicationSuggestions) ? data.medicationSuggestions : [], [data?.medicationSuggestions]);
  const activeEpisode = data?.activeEpisode ?? null;
  const activeEpisodeId = activeEpisode?.id ?? null;

  useEffect(() => {
    // An ended or replaced episode must not keep an open start-time editor.
    setEditingStart(false);
  }, [activeEpisodeId]);

  const fetchPreview = async (input = startedAtInput) => {
    const startedAt = parseSgtDateTime(input);
    if (startedAt == null) return;
    try {
      const response = await fetch(`/api/sick-mode?babyId=${encodeURIComponent(babyId)}&startedAt=${startedAt}`, { cache: "no-store" });
      const next = await response.json() as SickModeResponse;
      if (response.ok && next.schemaReady) setPreview(next.baselinePreview);
    } catch {
      // The start form remains editable offline; submission will fail closed.
    }
  };

  useEffect(() => {
    if (!showStart || activeEpisode) return;
    const timer = window.setTimeout(() => void fetchPreview(), 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showStart, startedAtInput, activeEpisode?.id]);

  const reportMutationError = async (error: unknown) => {
    await onRefresh();
    const status = (error as { status?: number }).status;
    alert(status === 409 ? "Sick mode changed on another device. The latest details have been loaded." : error instanceof Error ? error.message : "Could not update sick mode.");
  };

  const startSickMode = async () => {
    const startedAt = parseSgtDateTime(startedAtInput);
    // Drop a row only when it is entirely untouched; a partially entered
    // interval or an unchecked As needed must reach validation instead of
    // being silently discarded.
    const medicationInputs = medicationDrafts.filter((draft) => !isUntouchedMedicationDraft(draft));
    if (startedAt == null || busy) return;
    if (medicationInputs.some((draft) => !draft.name.trim() || !draft.doseText.trim())) {
      alert("Each medication needs a name and prescribed dose.");
      return;
    }
    const scheduleError = medicationInputs
      .map((draft) => medicationScheduleValidationError(draft))
      .find((message): message is string => Boolean(message));
    if (scheduleError) {
      alert(scheduleError);
      return;
    }
    if (preview?.requiresIncompleteConfirmation && !confirmIncomplete && !manualBaseline.trim()) {
      alert("Confirm the incomplete baseline or enter a manual usual daily amount.");
      return;
    }
    setBusy(true);
    try {
      const start = await mutateSickMode({ action: "start", babyId, startedAt, confirmIncomplete, ...(manualBaseline.trim() ? { manualBaselineMl: Number(manualBaseline) } : {}) });
      const episodeId = String(start.data.episodeId ?? start.data.id ?? "");
      if (!episodeId) throw new Error("Sick mode started, but its medication setup could not be linked. Refresh and add medications from the active episode.");
      const pending = [...medicationInputs];
      try {
        for (const medication of medicationInputs) {
          await mutateSickMode(buildOnboardingMedicationAddPayload({ babyId, episodeId, medication }));
          pending.shift();
        }
      } catch (error) {
        const remaining = pending.length > 0 ? pending : [EMPTY_MEDICATION()];
        if (onAddMedication && pending.length > 0) {
          onAddMedication(pending, episodeId);
          setMedicationDrafts([EMPTY_MEDICATION()]);
        } else {
          setMedicationDrafts(remaining);
        }
        throw error;
      }
      setShowStart(false);
      setMedicationDrafts([EMPTY_MEDICATION()]);
      await onRefresh();
    } catch (error) {
      await reportMutationError(error);
    } finally {
      setBusy(false);
    }
  };

  const endSickMode = async () => {
    if (!activeEpisode || busy || !confirm("End this sick-mode episode? Its history will be preserved.")) return;
    setBusy(true);
    try {
      await mutateSickMode({ action: "end", babyId, episodeId: activeEpisode.id });
      await onRefresh();
    } catch (error) {
      await reportMutationError(error);
    } finally {
      setBusy(false);
    }
  };

  // Shares the parent's single-writer busy guard with start/end so sibling
  // lifecycle actions can never race.
  const resumeEpisode = async (episode: SickEpisode, options?: { skipConfirm?: boolean }): Promise<ResumeOutcome> => {
    if (busy || isStale || episode.endedAt == null) return { status: "blocked" };
    if (!options?.skipConfirm && !confirm("Resume this sick-mode episode? The time since it ended becomes continuous sick mode. Medications and recorded doses are kept.")) {
      return { status: "cancelled" };
    }
    const payload = buildResumePayload({ babyId, episode });
    setBusy(true);
    try {
      await mutateSickMode(payload);
      // The mutation already committed; a failed refresh must not surface as a failed save.
      try { await onRefresh(); } catch {}
      return { status: "resumed" };
    } catch (error) {
      if (isSickModeConflict(error, "STALE_EPISODE")) {
        try { await onRefresh(); } catch {}
        return { status: "stale" };
      }
      if (isSickModeConflict(error, "EPISODE_OVERLAP")) {
        try { await onRefresh(); } catch {}
        return { status: "overlap" };
      }
      return { status: "error", message: error instanceof Error ? error.message : "Could not resume this episode." };
    } finally {
      setBusy(false);
    }
  };

  if (display === "dashboard" && (!data?.schemaReady || !activeEpisode)) return null;

  if (!data) {
    if (!isStale) return <p role="status" className="text-sm text-muted">Loading sick-mode settings…</p>;
    return (
      <section className="rounded-lg border border-warning/30 bg-surface p-4 shadow-sm" aria-label="Sick mode could not load">
        <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-warm-brown">Sick mode</h2><p className="mt-0.5 text-xs text-warning">Couldn’t load sick-mode details. The rest of the dashboard is still available.</p></div><button type="button" onClick={() => void onRefresh()} className="min-h-9 shrink-0 rounded-lg border border-border px-3 text-sm font-semibold text-warm-brown">Retry</button></div>
      </section>
    );
  }

  if (!data.schemaReady) {
    return (
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm" aria-label="Sick mode unavailable">
        <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-semibold text-warm-brown">Sick mode</h2><p className="mt-0.5 text-xs text-muted">Database setup is required before sick mode can be started.</p></div><button type="button" disabled className="min-h-9 shrink-0 rounded-lg border border-border px-3 text-sm font-semibold text-muted opacity-60">Start</button></div>
      </section>
    );
  }

  if (!activeEpisode) {
    return (
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm" aria-labelledby="sick-mode-heading">
        {isStale && <p role="status" className="mb-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">Couldn’t refresh sick mode. Details may be out of date; actions are paused until it reconnects.</p>}
        <div className="flex items-center justify-between gap-3">
          <div><h2 id="sick-mode-heading" className="text-base font-semibold text-warm-brown">Sick mode</h2><p className="mt-0.5 text-xs text-muted">Track fever, medication, feeds and pee in one place.</p></div>
          <button type="button" disabled={busy || isStale} onClick={() => { if (!showStart) { setStartedAtInput(sgtDateTimeInput()); setPreview(data.baselinePreview); setConfirmIncomplete(false); setManualBaseline(""); } setShowStart(value => !value); }} aria-expanded={showStart} className="min-h-9 shrink-0 rounded-lg border border-terracotta/30 bg-terracotta/10 px-3 py-2 text-sm font-semibold text-accent-strong disabled:opacity-50">{showStart ? "Cancel" : "Start"}</button>
        </div>
        {showStart && (
          <div className="mt-4 border-t border-border pt-4">
            <label className="block text-xs font-medium text-warm-brown-light">Sick mode started<input type="datetime-local" value={startedAtInput} onChange={(event) => setStartedAtInput(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown" /></label>
            <div className="mt-3 rounded-lg bg-cream/70 p-3 text-xs leading-relaxed text-muted">
              <p className="font-semibold text-warm-brown">Usual daily intake: {preview?.medianDailyMl != null ? `${preview.medianDailyMl} ml` : "Not enough history"}</p>
              <p className="mt-1">{preview?.fromSickDays ? `Based on ${preview.availableDayCount} sick days before activation, because none of the 7 days before it were well days.` : `Based on ${preview?.availableDayCount ?? 0} of 7 completed days before activation.`} Unlogged days are not counted as zero.</p>
              {preview?.requiresIncompleteConfirmation && (
                <label className="mt-2 flex min-h-11 items-center gap-2"><input type="checkbox" checked={confirmIncomplete} onChange={(event) => setConfirmIncomplete(event.target.checked)} className="h-5 w-5 rounded border-border" />Use this incomplete baseline</label>
              )}
              {(preview?.requiresManualBaseline || preview?.requiresIncompleteConfirmation) && (
                <label className="mt-2 block font-medium text-warm-brown-light">Or set usual daily intake manually<input type="number" min="1" inputMode="numeric" value={manualBaseline} onChange={(event) => setManualBaseline(event.target.value)} placeholder="ml per full day" className="mt-1 min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2 text-base text-warm-brown" /></label>
              )}
            </div>
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between"><p className="text-sm font-semibold text-warm-brown">Medications</p><button type="button" onClick={() => setMedicationDrafts((items) => [...items, EMPTY_MEDICATION()])} className="inline-flex min-h-9 items-center gap-1 px-2 text-xs font-semibold text-accent-strong"><Plus aria-hidden="true" className="h-4 w-4" />Add another</button></div>
              {medicationDrafts.map((draft, index) => <MedicationFields key={draft.key} draft={draft} suggestions={suggestions} removable={medicationDrafts.length > 1} onChange={(next) => setMedicationDrafts((items) => items.map((item, itemIndex) => itemIndex === index ? next : item))} onRemove={() => setMedicationDrafts((items) => items.filter((_, itemIndex) => itemIndex !== index))} />)}
            </div>
            <button type="button" onClick={startSickMode} disabled={busy} className="mt-4 min-h-9 w-full rounded-lg bg-terracotta-dark px-4 py-3 text-sm font-semibold text-on-accent disabled:opacity-50">{busy ? "Starting…" : "Start sick mode"}</button>
          </div>
        )}
        <EpisodeArchive babyId={babyId} data={data} busy={busy} isStale={isStale} startFlowOpen={showStart} onResume={resumeEpisode} onRefresh={onRefresh} />
      </section>
    );
  }

  if (display === "controls") {
    return (
      <section aria-label="Sick-mode settings" className="space-y-4">
        {isStale && <p role="status" className="rounded-lg border border-warning/30 bg-surface-muted px-3 py-2 text-xs text-warning">Couldn’t refresh sick mode. Actions are paused until it reconnects.</p>}
        <div className="rounded-xl border border-terracotta/30 bg-surface-muted p-4">
          <p className="text-sm font-semibold text-accent-strong">Sick mode active</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="text-xs text-muted">Since {formatDate(activeEpisode.startedAt)} · {formatTime(activeEpisode.startedAt)}</p>
            {!editingStart && (
              <button type="button" aria-label="Edit sick-mode start time" title="Edit sick-mode start time" disabled={busy || isStale} onClick={() => setEditingStart(true)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-accent-strong disabled:opacity-50"><Pencil aria-hidden="true" className="h-3.5 w-3.5" /></button>
            )}
          </div>
          {editingStart ? (
            <SickModeStartEditor babyId={babyId} episode={activeEpisode} now={now} disabled={isStale} busy={busy} onBusy={setBusy} onClose={() => setEditingStart(false)} onRefresh={onRefresh} />
          ) : (
            <>
              <p className="mt-3 text-sm leading-relaxed text-warm-brown">The app stays in its care theme until you end this episode. Temperature, pee and medications remain on your dashboard.</p>
              <p className="mt-3 text-xs text-muted">Usual daily intake: {activeEpisode.baselineDailyMl} ml · 50% full-day threshold: {activeEpisode.baselineDailyMl / 2} ml</p>
            </>
          )}
          <button type="button" onClick={endSickMode} disabled={busy || isStale || editingStart} className="mt-4 min-h-9 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold text-warm-brown disabled:opacity-50">End mode</button>
        </div>
        <EpisodeArchive babyId={babyId} data={data} busy={busy} isStale={isStale} startFlowOpen={showStart} onResume={resumeEpisode} onRefresh={onRefresh} />
      </section>
    );
  }

  const summary = data.summary;
  const temperature = summary?.latestTemperature ?? null;
  const temperatureElapsed = temperature ? formatElapsedSince(temperature.measuredAt, now) : null;
  const temperatureOverdue = temperature ? now - temperature.measuredAt > 60 * 60 * 1000 : false;
  const latestDiapers = summary?.latestDiapers ?? [];
  const newestDiaper = latestDiapers[0];
  const diaperHistory = latestDiapers.slice(0, DIAPER_HISTORY_COUNT);
  const diaperTodayKey = sgtDateKey(now);
  const diaperWhen = (diaper: SickDiaperSummary) => {
    const time = formatTime(diaper.startedAt).replace(/ hrs$/, "");
    return sgtDateKey(diaper.startedAt) === diaperTodayKey ? time : `${formatDate(diaper.startedAt)} · ${time}`;
  };

  const medicationRows = data.medications.map((medication) => <MedicationRow key={medication.id} babyId={babyId} episodeId={activeEpisode.id} medication={medication} now={now} busy={busy || isStale} onBusy={setBusy} onChanged={onRefresh} onLog={onLogMedication} />);
  const medicationSummaryInfo = medicationSummary(data.medications, now);

  return (
    <section className="health-check-in rounded-lg border border-terracotta/30 bg-surface p-2 shadow-sm" aria-labelledby="sick-mode-heading">
      {isStale && <p role="status" className="mb-3 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">Couldn’t refresh sick mode. Details may be out of date; actions are paused until it reconnects.</p>}
      <div className="flex items-start justify-between gap-3">
        <h2 id="sick-mode-heading" className="glance-card-title text-warm-brown">Health check-in</h2>
      </div>

      <div className="health-readings mt-1 grid grid-cols-2 gap-2">
        <div className="health-reading rounded-md bg-cream/70 px-2 py-1">
          <button type="button" aria-label="Log temperature" disabled={busy || isStale || !onLogActivity} onClick={() => onLogActivity?.("temperature")} className="health-log-action flex min-h-6 w-full items-center gap-2 text-sm font-semibold text-accent-strong underline-offset-4 hover:underline disabled:opacity-50"><Thermometer aria-hidden="true" className="h-4 w-4" />Temperature</button>
          {temperature ? <><p className="temperature-value font-semibold tabular-nums text-warm-brown">{temperature.celsius} °C{temperature.method && <span className="ml-1 text-xs font-normal capitalize text-muted">{temperature.method}</span>}</p><p className={`temperature-recency tabular-nums ${temperatureOverdue ? "font-semibold text-danger" : "text-muted"}`}>Last measured <span className="whitespace-nowrap">{temperatureElapsed}</span>{temperatureOverdue && <span className="sr-only"> · Overdue</span>}</p></> : <p className="mt-2 text-xs font-medium text-danger">No temperature recorded</p>}
        </div>
        <div className="health-reading rounded-md bg-cream/70 px-2 py-1">
          <button type="button" aria-label="Log diaper" disabled={busy || isStale || !onLogActivity} onClick={() => onLogActivity?.("diaper")} className="health-log-action flex min-h-6 flex-wrap items-center gap-2 text-sm font-semibold text-accent-strong underline-offset-4 hover:underline disabled:opacity-50"><Droplets aria-hidden="true" className="h-4 w-4" />Pee today<span className="ml-auto whitespace-nowrap text-base leading-5 font-semibold tabular-nums text-warm-brown">{summary?.peeUnitsToday ?? 0} units</span></button>
          <p className="pee-recency text-muted">{summary?.wetDiaperCountToday ?? 0} wet diapers · {summary?.lastWetAt ? `last ${formatElapsedSince(summary.lastWetAt, now)}` : "no wet diaper logged today"}</p>
        </div>
      </div>

      <div className="health-diapers mt-1 border-t border-border/70 pt-0">
        {newestDiaper ? (
          <LatestEntriesDisclosure
            className="health-diapers-disclosure"
            title="Latest diapers"
            titleClassName="latest-diapers-title text-muted"
            summaryWrapperClassName="flex flex-wrap items-baseline gap-x-1.5 gap-y-0"
            summary={
              <>
                <span className="latest-entries-when font-semibold tabular-nums text-warm-brown">{diaperWhen(newestDiaper)}</span>
                <span className="latest-entries-elapsed whitespace-nowrap font-semibold tabular-nums text-muted"><span aria-hidden="true">· </span>{formatElapsedSince(newestDiaper.startedAt, now)}</span>
                <span className="latest-entries-contents text-muted">{diaperContentsLabel(newestDiaper)}</span>
              </>
            }
            entries={
              <div className="health-diaper-list mt-1">
                {diaperHistory.map((diaper) => (
                  <div key={diaper.id} data-diaper-row={diaper.id} className="health-diaper-row flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0 py-0 text-[11px] leading-4">
                    <span className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
                      <span className="latest-entries-when font-semibold text-warm-brown">{diaperWhen(diaper)}</span>
                      <span className="latest-entries-elapsed whitespace-nowrap text-muted"><span aria-hidden="true">· </span>{formatElapsedSince(diaper.startedAt, now)}</span>
                    </span>
                    <span className="latest-entries-contents text-muted">{diaperContentsLabel(diaper)}</span>
                  </div>
                ))}
              </div>
            }
            footer={
              <button type="button" aria-label="Log a new diaper" disabled={busy || isStale || !onLogActivity} onClick={() => onLogActivity?.("diaper")} className="health-log-action mt-2 inline-flex min-h-6 items-center gap-1 text-xs font-semibold text-accent-strong underline-offset-4 hover:underline disabled:opacity-50">Log a new diaper</button>
            }
          />
        ) : (
          <div className="health-diapers-empty">
            <p className="latest-entries-title latest-diapers-title text-muted">Latest diapers</p>
            <p className="mt-1 text-xs text-muted">No diapers logged yet.</p>
          </div>
        )}
      </div>

      <div className="health-medications mt-1 border-t border-border/70 pt-0">
        <div className="flex items-center justify-between gap-3"><button type="button" aria-label="Log medication" disabled={busy || isStale || !onLogMedication} onClick={() => onLogMedication?.()} className="health-log-action min-h-6 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent-strong underline-offset-4 hover:underline disabled:opacity-50">Medications</button><button type="button" aria-label="Add medication prescription" disabled={busy || isStale || !onAddMedication} onClick={() => onAddMedication?.()} className="inline-flex min-h-6 items-center gap-1 px-2 text-xs font-semibold text-accent-strong disabled:opacity-50"><Plus aria-hidden="true" className="h-4 w-4" />Add</button></div>
        {data.medications.length === 0 ? <p className="mt-1 text-xs text-muted">No medications added.</p> : data.medications.length < MEDICATION_COLLAPSE_FROM ? <div>{medicationRows}</div> : (
          <LatestEntriesDisclosure
            className="health-medications-disclosure"
            title={medicationSummaryInfo.label}
            titleClassName="text-muted"
            summaryWrapperClassName="flex flex-wrap items-baseline gap-x-1.5 gap-y-0"
            summary={medicationSummaryInfo.headline && (
              <>
                <span className="medication-summary-name font-semibold text-warm-brown">{medicationSummaryInfo.headline.name}</span>
                <span data-medication-summary-tone={medicationSummaryInfo.headline.tone} className={`medication-summary-detail tabular-nums ${medicationSummaryInfo.headline.tone === "overdue" ? "font-semibold text-danger" : medicationSummaryInfo.headline.tone === "due" ? "font-semibold text-warning" : "text-muted"}`}>{medicationSummaryInfo.headline.detail}</span>
              </>
            )}
            entries={<div>{medicationRows}</div>}
          />
        )}
      </div>

      {summary?.lastCompletedDayConcern && <p className="mt-4 rounded-lg border border-danger/20 bg-danger/10 px-3 py-2 text-xs leading-relaxed text-danger">On {summary.lastCompletedDayConcern.date}, {summary.lastCompletedDayConcern.totalMl} ml was logged—below the episode’s {summary.lastCompletedDayConcern.thresholdMl} ml 50% full-day intake threshold.</p>}
    </section>
  );
}
