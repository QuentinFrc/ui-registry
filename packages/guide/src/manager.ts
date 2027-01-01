import { warn } from "./dev.js";
import { createDomDriver, hasDom } from "./dom-driver.js";
import type { GuideDriver } from "./driver.js";
import { createHeadlessDriver } from "./headless-driver.js";
import { createHookRunner } from "./hooks.js";
import {
  type GuidePresentation,
  INTERNALS,
  type InternalManager,
} from "./internals.js";
import { createLayoutTracker } from "./layout.js";
import { createNavigation } from "./navigation.js";
import { resolveEntryOptions, resolveManagerDefaults } from "./options.js";
import { defaultPlacement } from "./placement.js";
import { createRecordStore } from "./records.js";
import { createRegistry } from "./registry.js";
import {
  createRun,
  currentEntry,
  currentStepId,
  type RunInternal,
  type StartPoint,
} from "./run.js";
import { localStorageAdapter } from "./storage.js";
import { createTargets } from "./targets.js";
import { createTransitions } from "./transitions.js";
import type {
  EndReason,
  Guide,
  GuideEntry,
  GuideEvent,
  GuideManager,
  GuideManagerOptions,
  GuideRun,
  GuideState,
  GuideStep,
  StartOptions,
} from "./types.js";

const indexGuides = (guides: readonly Guide[]): Map<string, Guide> => {
  const byId = new Map<string, Guide>();
  const steps = new Map<string, GuideStep>();
  for (const guide of guides) {
    if (byId.has(guide.id)) {
      throw new Error(`createGuideManager: duplicate guide id "${guide.id}".`);
    }
    byId.set(guide.id, guide);
    for (const { step } of guide.steps) {
      const known = steps.get(step.id);
      if (known && known !== step) {
        warn(`Two distinct steps share the id "${step.id}".`);
      }
      steps.set(step.id, step);
    }
  }
  return byId;
};

/**
 * The manager on a given driver: runs and their start and end, on top of the
 * records, the registry, the layout and the transitions.
 *
 * @internal Tests inject a fake driver; the app calls `createGuideManager`.
 */
export const createManager = (
  options: GuideManagerOptions,
  driver: GuideDriver
): GuideManager => {
  const guides = indexGuides(options.guides);
  const defaults = resolveManagerDefaults(options);

  let destroyed = false;
  /** The current run, after those still running their cleanup hooks. */
  let runs: RunInternal[] = [];
  let unbindKeys: (() => void) | null = null;
  const listeners = new Set<() => void>();

  const currentRun = (): RunInternal | undefined =>
    runs.find((run) => !run.ending);

  const emit = (event: GuideEvent) => {
    try {
      options.onEvent?.(event);
    } catch (error) {
      warn("`onEvent` threw.", error);
    }
  };

  const navigation = createNavigation();
  const records = createRecordStore({
    emit,
    guides: options.guides,
    onChange: () => refresh(),
    storage: options.storage ?? localStorageAdapter(),
  });
  const registry = createRegistry((stepId) => {
    // Once React is done with the commit: a ref that changes on each render is
    // detached, then attached again, and the step must not be lost in between.
    queueMicrotask(() => {
      const run = currentRun();
      if (run?.phase === "active" && currentStepId(run) === stepId) {
        // In place: the layout never goes through `null` for subscribers.
        layout.update(run);
      }
    });
  });
  const targets = createTargets(driver, registry);
  const layout = createLayoutTracker({
    collisionContainer: options.collisionContainer,
    driver,
    onLost: (run) => transitions.lose(run),
    targets,
  });
  const hooks = createHookRunner({
    defaults,
    getManager: () => manager,
    navigation,
    registry,
    targets,
  });

  // ---------------------------------------------------------------------------
  // State (§6)

  const isDismissible = (run: RunInternal): boolean => {
    const entry = run.entries[run.current] ?? run.entries[run.target];
    return resolveEntryOptions(entry as GuideEntry, run.guide, defaults)
      .dismissible;
  };

  const snapshot = (run: RunInternal): GuideRun => {
    const entry = currentEntry(run);
    return {
      guide: run.guide,
      status: run.phase,
      step: entry?.step ?? null,
      entry,
      entries: run.entries,
      index: entry ? run.current : run.target,
      total: run.entries.length,
      dismissible: isDismissible(run),
    };
  };

  const buildState = (): GuideState => {
    const latest = runs.at(-1);
    return {
      run: latest && !latest.superseded ? snapshot(latest) : null,
      records: records.all,
      hydrated: records.hydrated,
    };
  };

  const initialState = buildState();
  let state = initialState;

  const refresh = () => {
    state = buildState();
    for (const listener of [...listeners]) {
      listener();
    }
  };

  // ---------------------------------------------------------------------------
  // End & cleanup (§8)

  const release = (run: RunInternal, reason: EndReason) => {
    for (const fn of run.releases.reverse()) {
      fn();
    }
    runs = runs.filter((other) => other !== run);
    if (runs.length === 0 && unbindKeys) {
      unbindKeys();
      unbindKeys = null;
    }
    emit({
      type: "end",
      guideId: run.guide.id,
      stepId: currentStepId(run),
      reason,
    });
    refresh();
  };

  const endRun = async (
    run: RunInternal,
    reason: EndReason,
    errorPhase: string = reason
  ) => {
    if (run.ending) {
      return;
    }
    run.ending = true;
    run.controller.abort();
    transitions.setTransitioning(run);
    try {
      await hooks.cleanupHooks(run, (failure) =>
        transitions.emitError(run, failure, { phase: "cleanup" })
      );
      if (!run.restarted) {
        records.writeEnd(run, reason, errorPhase);
      }
    } finally {
      release(run, reason);
    }
  };

  const transitions = createTransitions({
    defaults,
    driver,
    emit,
    endRun,
    getManager: () => manager,
    hooks,
    isDismissible,
    layout,
    records,
    refresh,
    registry,
    targets,
  });

  // ---------------------------------------------------------------------------
  // Start (§3, §5)

  const whenContext = (guide: Guide) => ({
    guide,
    pathname: navigation.pathname,
    manager,
  });

  const isWhenOk = (guide: Guide) =>
    guide.when ? guide.when(whenContext(guide)) : true;

  const resolveStart = (
    guide: Guide,
    entries: GuideEntry[],
    from: StartOptions["from"]
  ): StartPoint | null => {
    if (from === undefined || from === "resume") {
      const record = records.all[guide.id];
      const index =
        record?.status === "in-progress"
          ? entries.findIndex((entry) => entry.step.id === record.stepId)
          : -1;
      return index >= 0
        ? { index, resumed: true, direction: "jump" }
        : { index: 0, resumed: false, direction: "forward" };
    }
    if (from === "start") {
      return { index: 0, resumed: false, direction: "forward" };
    }
    const index = entries.findIndex((entry) => entry.step.id === from);
    return index >= 0 ? { index, resumed: false, direction: "jump" } : null;
  };

  const refuse = (guideId: string, why: string): false => {
    warn(`start("${guideId}") refused: ${why}.`);
    return false;
  };

  const checkStart = (
    guide: Guide,
    replace: boolean
  ): string | RunInternal | null => {
    if (destroyed) {
      return "the manager is destroyed";
    }
    const existing = currentRun();
    if (existing?.guide.id === guide.id) {
      return "the guide is already running";
    }
    if (!isWhenOk(guide)) {
      return "the guide is not eligible (`when`)";
    }
    if (existing && !replace) {
      return `the guide "${existing.guide.id}" is running (use \`replace\`)`;
    }
    return existing ?? null;
  };

  /**
   * A run starting while another one is still ending (`replace`, or a
   * start during its cleanup) inherits its focus restore and scroll unlock:
   * capturing again would restore the focus to the leaving Frame and nest
   * the scroll lock (the inner lock would restore `overflow: hidden`).
   */
  const takeOverOrCapture = (run: RunInternal) => {
    const leaving = runs.find(
      (other) => other.ending && other.releases.length > 0
    );
    if (leaving) {
      run.releases = leaving.releases.splice(0);
      return;
    }
    run.releases.push(driver.captureFocus());
    if (defaults.scroll.lock) {
      run.releases.push(driver.lockScroll());
    }
  };

  /** Emits `start` and requests the first step of a new run. */
  const launch = (
    run: RunInternal,
    start: StartPoint,
    from: StartOptions["from"]
  ) => {
    const announce = (index: number, resumed: boolean) =>
      emit({
        type: "start",
        guideId: run.guide.id,
        stepId: (run.entries[index] as GuideEntry).step.id,
        resumed,
      });
    const begin = (point: StartPoint) => {
      announce(point.index, point.resumed);
      transitions.request(run, point.index, point.direction);
    };
    const resumes = from === undefined || from === "resume";
    if (records.hydrated || !resumes) {
      begin(start);
      return;
    }
    // The default `from: "resume"` needs the records: the first transition
    // waits for the hydration (the run is listed, without a step, meanwhile).
    const initial = run.controller;
    refresh();
    records.whenHydrated.then(() => {
      if (run.ending) {
        return;
      }
      if (run.controller === initial) {
        begin(resolveStart(run.guide, run.entries, from) as StartPoint);
      } else {
        // Moved (next/prev/goTo) before the hydration: that request stands.
        announce(run.target, false);
      }
    });
  };

  const startRun = (
    guide: Guide,
    { from, replace = false }: StartOptions
  ): boolean => {
    const check = checkStart(guide, replace);
    if (typeof check === "string") {
      return refuse(guide.id, check);
    }
    const ctx = whenContext(guide);
    const entries = guide.steps.filter(
      (entry) => !entry.when || entry.when(ctx)
    );
    const start = entries.length > 0 && resolveStart(guide, entries, from);
    if (!start) {
      return refuse(
        guide.id,
        entries.length > 0 ? `unknown step "${from}"` : "no eligible step"
      );
    }
    if (check) {
      endRun(check, "replaced");
    }
    for (const leaving of runs) {
      leaving.superseded = true;
      leaving.restarted ||= leaving.guide.id === guide.id;
    }
    const run = createRun(guide, entries, start.index);
    runs = [...runs, run];
    if (defaults.keyboard && !unbindKeys) {
      unbindKeys = driver.listenKeys(onKey);
    }
    takeOverOrCapture(run);
    launch(run, start, from);
    return true;
  };

  // ---------------------------------------------------------------------------
  // Controls

  const next = (): boolean => {
    const run = currentRun();
    if (!run) {
      return false;
    }
    const base = run.current >= 0 ? run.current : run.target;
    if (base + 1 >= run.entries.length) {
      endRun(run, "completed");
    } else {
      transitions.request(run, base + 1, "forward");
    }
    return true;
  };

  const prev = (): boolean => {
    const run = currentRun();
    if (!run) {
      return false;
    }
    const base = run.current >= 0 ? run.current : run.target;
    if (base <= 0) {
      return false;
    }
    transitions.request(run, base - 1, "backward");
    return true;
  };

  const goTo = (stepId: string): boolean => {
    const run = currentRun();
    const index =
      run?.entries.findIndex((entry) => entry.step.id === stepId) ?? -1;
    if (!run || index < 0) {
      return false;
    }
    transitions.request(run, index, "jump");
    return true;
  };

  const end = (reason: "completed" | "dismissed" = "dismissed"): boolean => {
    const run = currentRun();
    if (!run) {
      return false;
    }
    if (reason === "dismissed" && !isDismissible(run)) {
      warn(`end("dismissed") refused: "${run.guide.id}" is not dismissible.`);
      return false;
    }
    endRun(run, reason);
    return true;
  };

  /** Without a run: keeps the step of an in-progress record. */
  const dismiss = (guideId: string): boolean => {
    const guide = guides.get(guideId);
    if (!guide) {
      return false;
    }
    if (currentRun()?.guide.id === guideId) {
      return end("dismissed");
    }
    if (runs.some((run) => run.guide.id === guideId)) {
      // Still ending (slow cleanup hooks): it writes its own record.
      return false;
    }
    if (!(guide.dismissible ?? defaults.dismissible)) {
      warn(`dismiss("${guideId}") refused: not dismissible.`);
      return false;
    }
    const previous = records.all[guideId];
    const stepId =
      previous?.status === "in-progress" ? previous.stepId : undefined;
    records.write(guide, {
      status: "dismissed",
      version: guide.version,
      updatedAt: Date.now(),
      ...(stepId ? { stepId } : {}),
    });
    emit({
      type: "end",
      guideId,
      stepId: stepId ?? null,
      reason: "dismissed",
    });
    return true;
  };

  function onKey(key: string): boolean {
    if (key === "Escape") {
      return end();
    }
    if (key === "ArrowRight") {
      return next();
    }
    return key === "ArrowLeft" && prev();
  }

  const getPresentation = (): GuidePresentation | null => {
    const run = currentRun();
    const entry = run && currentEntry(run);
    if (!entry) {
      return null;
    }
    const { side, align, sideOffset, spotlightPadding } = resolveEntryOptions(
      entry,
      run.guide,
      defaults
    );
    return {
      side,
      align,
      sideOffset,
      spotlightPadding,
      margin: defaults.viewportMargin,
      placement: options.placement ?? defaultPlacement,
    };
  };

  const manager: InternalManager = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getLayout: layout.get,
    subscribeLayout: layout.subscribe,
    start: (guideId, startOptions = {}) => {
      const guide = guides.get(guideId);
      if (!guide) {
        return refuse(guideId, "unknown guide");
      }
      return startRun(guide, startOptions);
    },
    next,
    prev,
    goTo,
    end,
    dismiss,
    resetRecord: (guideId) => {
      const guide = guides.get(guideId);
      if (guide) {
        records.write(guide, null);
      }
    },
    setRouter: navigation.setRouter,
    destroy: () => {
      if (destroyed) {
        return;
      }
      destroyed = true;
      const run = currentRun();
      if (run) {
        endRun(run, "destroyed");
      }
      disconnect();
    },
    [INTERNALS]: {
      getContent: registry.contentOf,
      getInitialState: () => initialState,
      getPresentation,
      registerAnchor: registry.registerAnchor,
      registerContent: registry.registerContent,
      registerLifecycle: registry.registerLifecycle,
      subscribeRegistry: registry.subscribe,
    },
  };

  const disconnect = records.connect();
  return manager;
};

/** Creates the guide manager: runs, transitions, records and events. */
export const createGuideManager = (
  options: GuideManagerOptions
): GuideManager =>
  createManager(options, hasDom() ? createDomDriver() : createHeadlessDriver());
