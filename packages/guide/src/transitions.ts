import { runBounded, withAbort } from "./async.js";
import { warn } from "./dev.js";
import type { GuideDriver } from "./driver.js";
import type { HookRunner } from "./hooks.js";
import type { LayoutTracker } from "./layout.js";
import {
  type ManagerDefaults,
  resolveEntryOptions,
  resolveGuideHookTimeout,
  resolveOnError,
} from "./options.js";
import type { RecordStore } from "./records.js";
import type { Registry } from "./registry.js";
import {
  currentEntry,
  type RunInternal,
  type StageError,
  type Transition,
} from "./run.js";
import type { Targets } from "./targets.js";
import type {
  Direction,
  EndReason,
  ErrorAction,
  GuideEntry,
  GuideEvent,
  GuideManager,
  GuideStep,
} from "./types.js";

const noop = (): void => undefined;

interface TransitionsOptions {
  defaults: ManagerDefaults;
  driver: GuideDriver;
  emit: (event: GuideEvent) => void;
  endRun: (
    run: RunInternal,
    reason: EndReason,
    errorPhase?: string
  ) => Promise<void>;
  getManager: () => GuideManager;
  hooks: HookRunner;
  isDismissible: (run: RunInternal) => boolean;
  layout: LayoutTracker;
  records: RecordStore;
  /** Rebuilds the state and notifies its subscribers. */
  refresh: () => void;
  registry: Registry;
  targets: Targets;
}

/**
 * Moves a run from step to step (§7), with the missing targets and the
 * errors (§9) met on the way.
 *
 * @internal
 */
export const createTransitions = ({
  defaults,
  driver,
  emit,
  endRun,
  getManager,
  hooks,
  isDismissible,
  layout,
  records,
  refresh,
  registry,
  targets,
}: TransitionsOptions) => {
  const entryOptions = (run: RunInternal, entry: GuideEntry) =>
    resolveEntryOptions(entry, run.guide, defaults);

  const emitError = (
    run: RunInternal,
    failure: StageError,
    extra: { phase?: "cleanup"; error?: unknown; action?: ErrorAction } = {}
  ) => {
    emit({
      type: "error",
      guideId: run.guide.id,
      stepId: failure.entry.step.id,
      phase: extra.phase ?? failure.phase,
      error: "error" in extra ? extra.error : failure.error,
      ...(extra.action ? { action: extra.action } : {}),
    });
  };

  const setTransitioning = (run: RunInternal) => {
    layout.stop(run);
    run.phase = "transitioning";
    refresh();
  };

  const returnToCurrent = (run: RunInternal) => {
    run.phase = "active";
    run.target = run.current;
    refresh();
    layout.start(run);
  };

  const waitForEntry = (
    run: RunInternal,
    entry: GuideEntry,
    signal: AbortSignal
  ) =>
    targets.waitForStep(
      entry.step,
      entryOptions(run, entry).waitTimeout,
      signal
    );

  const scrollTo = async (step: GuideStep, signal: AbortSignal) => {
    await withAbort(
      driver
        .scrollIntoView(targets.sized(step), defaults.scroll, signal)
        .catch(noop),
      signal
    );
  };

  const renewController = (run: RunInternal): AbortSignal => {
    run.controller.abort();
    run.controller = new AbortController();
    return run.controller.signal;
  };

  const request = (run: RunInternal, to: number, direction: Direction) => {
    const signal = renewController(run);
    run.target = to;
    setTransitioning(run);
    transition(run, {
      from: run.current,
      to,
      direction,
      signal,
      attempt: 1,
      left: false,
    });
  };

  const commit = (
    run: RunInternal,
    transition: Transition,
    from: GuideEntry | null,
    to: GuideEntry
  ) => {
    transition.signal.throwIfAborted();
    run.current = transition.to;
    run.target = transition.to;
    run.phase = "active";
    records.write(run.guide, {
      status: "in-progress",
      version: run.guide.version,
      stepId: to.step.id,
      updatedAt: Date.now(),
    });
    layout.start(run);
    emit({
      type: "step",
      guideId: run.guide.id,
      stepId: to.step.id,
      index: transition.to,
      from: from?.step.id ?? null,
      direction: transition.direction,
    });
  };

  const transition = async (run: RunInternal, t: Transition) => {
    const from = run.entries[t.from] ?? null;
    const to = run.entries[t.to] as GuideEntry;
    try {
      if (from && !t.left) {
        await hooks.runHook(from.beforeLeave, "beforeLeave", run, t, from);
        await hooks.runLocalHooks("beforeLeave", run, t, from);
      }
      t.left = true;
      await hooks.ensureRoute(run, t, to);
      await hooks.runHook(to.beforeEnter, "beforeEnter", run, t, to);
      if (!(await waitForEntry(run, to, t.signal))) {
        await handleMissing(run, t, to);
        return;
      }
      await hooks.runLocalHooks("beforeEnter", run, t, to);
      await scrollTo(to.step, t.signal);
      commit(run, t, from, to);
      if (from) {
        await hooks.runLocalHooks("afterLeave", run, t, from);
        await hooks.runHook(from.afterLeave, "afterLeave", run, t, from);
      }
      await hooks.runHook(to.afterEnter, "afterEnter", run, t, to);
      await hooks.runLocalHooks("afterEnter", run, t, to);
    } catch (error) {
      if (!t.signal.aborted) {
        await handleError(run, t, error as StageError);
      }
    }
  };

  /** Moves past `t.to` in the transition's direction (skip). */
  const skipFrom = async (
    run: RunInternal,
    t: Transition,
    reason: "missing" | "error",
    errorPhase: string
  ) => {
    const delta = t.direction === "backward" ? -1 : 1;
    const next = t.to + delta;
    if (next >= 0 && next < run.entries.length) {
      if (run.current === t.to) {
        request(run, next, delta > 0 ? "forward" : "backward");
        return;
      }
      run.target = next;
      refresh();
      await transition(run, { ...t, to: next, attempt: 1, left: true });
      return;
    }
    if (delta > 0) {
      await endRun(run, "completed");
    } else if (run.current >= 0) {
      returnToCurrent(run);
    } else {
      await endRun(run, reason, errorPhase);
    }
  };

  const handleMissing = async (
    run: RunInternal,
    t: Transition,
    entry: GuideEntry
  ) => {
    const { onMissing, waitTimeout } = entryOptions(run, entry);
    warn(
      `Step "${entry.step.id}" of guide "${run.guide.id}" has no target${
        registry.expectsContent(entry.step.id) ? " or content" : ""
      } after ${waitTimeout} ms.`
    );
    emit({
      type: "missing",
      guideId: run.guide.id,
      stepId: entry.step.id,
      action: onMissing,
    });
    if (onMissing === "end") {
      await endRun(run, "missing", "missing");
      return;
    }
    await skipFrom(run, t, "missing", "missing");
  };

  /** Active anchor lost (§10): back to the wait of the current step. */
  const lose = (run: RunInternal) => {
    setTransitioning(run);
    reenter(run);
  };

  /**
   * Waits for the current step again, under the run's current signal: a new
   * request or `end()` still cancels it, but the hooks of the transition that
   * committed this step (`afterLeave`, `afterEnter`) are not aborted by a
   * target that flickers.
   */
  const reenter = async (run: RunInternal) => {
    const { signal } = run.controller;
    const entry = currentEntry(run) as GuideEntry;
    const t: Transition = {
      from: run.current,
      to: run.current,
      direction: "forward",
      signal,
      attempt: 1,
      left: true,
    };
    try {
      if (await waitForEntry(run, entry, signal)) {
        await scrollTo(entry.step, signal);
        returnToCurrent(run);
        return;
      }
    } catch {
      return;
    }
    await handleMissing(run, t, entry);
  };

  const resolveAction = async (
    run: RunInternal,
    t: Transition,
    failure: StageError
  ): Promise<ErrorAction | { failed: unknown }> => {
    try {
      return await runBounded(
        () =>
          resolveOnError(
            run.guide,
            defaults
          )({
            error: failure.error,
            phase: failure.phase,
            guide: run.guide,
            step: failure.entry.step,
            entry: failure.entry,
            direction: t.direction,
            attempt: t.attempt,
            manager: getManager(),
          }),
        resolveGuideHookTimeout(run.guide, defaults),
        t.signal
      );
    } catch (error) {
      return { failed: error };
    }
  };

  const effectiveAction = (
    run: RunInternal,
    t: Transition,
    action: ErrorAction
  ): ErrorAction => {
    if (action === "retry") {
      return t.attempt >= 2 ? "end" : "retry";
    }
    if (action === "stay") {
      return run.current >= 0 && isDismissible(run) ? "stay" : "end";
    }
    return action === "skip" ? "skip" : "end";
  };

  const handleError = async (
    run: RunInternal,
    t: Transition,
    failure: StageError
  ) => {
    const resolved = await resolveAction(run, t, failure);
    if (t.signal.aborted) {
      return;
    }
    if (typeof resolved === "object") {
      emitError(run, failure, { action: "end" });
      emitError(run, failure, { error: resolved.failed, action: "end" });
      await endRun(run, "error", failure.phase);
      return;
    }
    const action = effectiveAction(run, t, resolved);
    emitError(run, failure, { action });
    if (action === "retry") {
      setTransitioning(run);
      await transition(run, { ...t, attempt: t.attempt + 1, left: false });
    } else if (action === "skip") {
      setTransitioning(run);
      await skipFrom(run, t, "error", failure.phase);
    } else if (action === "stay") {
      returnToCurrent(run);
    } else {
      await endRun(run, "error", failure.phase);
    }
  };

  return { emitError, lose, request, setTransitioning };
};
