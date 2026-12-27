import { warn } from "./dev.js";
import type { GuideDriver } from "./driver.js";
import { isNonEmpty, sameRect } from "./geometry.js";
import { currentEntry, type RunInternal } from "./run.js";
import type { Targets } from "./targets.js";
import type { GuideEntry, GuideLayout, Rect } from "./types.js";

const sameLayout = (a: GuideLayout, b: GuideLayout): boolean =>
  a.rects.length === b.rects.length &&
  a.rects.every((rect, index) => sameRect(rect, b.rects[index] as Rect)) &&
  sameRect(a.view, b.view) &&
  a.viewport.width === b.viewport.width &&
  a.viewport.height === b.viewport.height;

const sameElements = (a: readonly Element[], b: readonly Element[]): boolean =>
  a.length === b.length && a.every((element, index) => element === b[index]);

interface LayoutTrackerOptions {
  collisionContainer: (() => Element | null) | undefined;
  driver: GuideDriver;
  /** The active step has no target left. */
  onLost: (run: RunInternal) => void;
  targets: Targets;
}

/**
 * Fast channel (§10): the rects of the active step's targets, followed while
 * the run is active. One run is active at a time, so there is one layout.
 *
 * @internal
 */
export const createLayoutTracker = ({
  collisionContainer,
  driver,
  onLost,
  targets,
}: LayoutTrackerOptions) => {
  let layout: GuideLayout | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const stop = (run: RunInternal) => {
    if (!run.untrack) {
      return;
    }
    run.untrack();
    run.untrack = null;
    run.tracked = [];
    layout = null;
    notify();
  };

  const measureView = (): Rect => {
    let container: Element | null = null;
    try {
      container = collisionContainer?.() ?? null;
    } catch (error) {
      warn("`collisionContainer` threw: using the viewport.", error);
    }
    return container
      ? driver.measure(container)
      : { x: 0, y: 0, ...driver.viewport() };
  };

  /**
   * Measures the active step's targets. Without any left, the run goes back
   * to the wait (§10). The observed elements follow the resolved ones: a
   * target replaced or added (selector matching a re-rendered node) is
   * observed from then on.
   */
  const update = (run: RunInternal) => {
    const step = (currentEntry(run) as GuideEntry).step;
    const elements: Element[] = [];
    const rects: Rect[] = [];
    for (const element of targets.resolve(step)) {
      const rect = driver.measure(element);
      if (isNonEmpty(rect)) {
        elements.push(element);
        rects.push(rect);
      }
    }
    if (rects.length === 0) {
      onLost(run);
      return;
    }
    if (!sameElements(run.tracked, elements)) {
      run.untrack?.();
      run.tracked = elements;
      run.untrack = driver.track(elements, () => update(run));
    }
    const next: GuideLayout = {
      rects,
      view: measureView(),
      viewport: driver.viewport(),
    };
    // Scroll and resize notifications that do not move anything are dropped.
    if (!(layout && sameLayout(layout, next))) {
      layout = next;
      notify();
    }
  };

  return {
    get: () => layout,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: (run: RunInternal) => {
      stop(run);
      update(run);
    },
    stop,
    update,
  };
};

export type LayoutTracker = ReturnType<typeof createLayoutTracker>;
