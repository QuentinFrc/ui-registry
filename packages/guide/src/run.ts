/**
 * Internal model of a run and of its transitions.
 *
 * @internal
 */
import type {
  Direction,
  ErrorPhase,
  Guide,
  GuideEntry,
  StepLifecycle,
} from "./types.js";

export type LifecyclePhase = keyof StepLifecycle;

/** A run, as the manager tracks it. */
export interface RunInternal {
  controller: AbortController;
  /** Committed index, `-1` before the first commit. */
  current: number;
  ending: boolean;
  entries: GuideEntry[];
  guide: Guide;
  phase: "transitioning" | "active";
  /** Focus restore, scroll unlock. */
  releases: (() => void)[];
  /** The same guide was restarted during this run's cleanup: no end record. */
  restarted: boolean;
  /** A newer run started during this run's cleanup: not in the state. */
  superseded: boolean;
  /** Latest requested index. */
  target: number;
  /** Elements observed while active (sized targets at the last measure). */
  tracked: readonly Element[];
  untrack: (() => void) | null;
}

/** Where a run starts. */
export interface StartPoint {
  direction: Direction;
  index: number;
  resumed: boolean;
}

/** One `current → target` request of a run (§7). */
export interface Transition {
  attempt: number;
  direction: Direction;
  from: number;
  /** `beforeLeave` of `from` already ran. */
  left: boolean;
  signal: AbortSignal;
  to: number;
}

/** Failure of a transition stage, attributed to the entry whose hook failed. */
export class StageError extends Error {
  readonly phase: ErrorPhase;
  readonly error: unknown;
  readonly entry: GuideEntry;

  constructor(phase: ErrorPhase, error: unknown, entry: GuideEntry) {
    super(`Guide transition failed during "${phase}".`);
    this.name = "StageError";
    this.phase = phase;
    this.error = error;
    this.entry = entry;
  }
}

export const createRun = (
  guide: Guide,
  entries: GuideEntry[],
  target: number
): RunInternal => ({
  guide,
  entries,
  current: -1,
  target,
  phase: "transitioning",
  controller: new AbortController(),
  ending: false,
  superseded: false,
  restarted: false,
  releases: [],
  tracked: [],
  untrack: null,
});

export const currentEntry = (run: RunInternal): GuideEntry | null =>
  run.entries[run.current] ?? null;

export const currentStepId = (run: RunInternal): string | null =>
  currentEntry(run)?.step.id ?? null;
