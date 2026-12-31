import { waitUntil } from "./async.js";
import type { GuideDriver } from "./driver.js";
import { isNonEmpty } from "./geometry.js";
import type { Registry } from "./registry.js";
import { resolveStepTarget } from "./step.js";
import type { GuideStep } from "./types.js";

/**
 * Targets of the steps (§10): registered anchors first, then the step's own
 * `target`, and the waits on them.
 *
 * @internal
 */
export const createTargets = (driver: GuideDriver, registry: Registry) => {
  const resolve = (step: GuideStep): Element[] =>
    registry.anchorsOf(step.id) ?? resolveStepTarget(step.target, driver.query);

  const isSized = (element: Element) => isNonEmpty(driver.measure(element));

  const sized = (step: GuideStep): Element[] => resolve(step).filter(isSized);

  const isReady = (step: GuideStep): boolean =>
    sized(step).length > 0 &&
    (!registry.expectsContent(step.id) || registry.hasContent(step.id));

  const subscribe = (notify: () => void) => {
    const stopWatching = driver.watch(notify);
    const unsubscribe = registry.subscribe(notify);
    return () => {
      stopWatching();
      unsubscribe();
    };
  };

  return {
    resolve,
    sized,
    /** Resolves `true` once the step can be shown, `false` on timeout. */
    waitForStep: (step: GuideStep, timeout: number, signal: AbortSignal) =>
      waitUntil(() => isReady(step), subscribe, timeout, signal),
    /** `ctx.waitFor`: a target only, for a step or a selector. */
    waitForTarget: (
      target: GuideStep | string,
      timeout: number,
      signal: AbortSignal
    ) =>
      waitUntil(
        () =>
          (typeof target === "string"
            ? resolveStepTarget(target, driver.query)
            : resolve(target)
          ).some(isSized),
        subscribe,
        timeout,
        signal
      ),
  };
};

export type Targets = ReturnType<typeof createTargets>;
