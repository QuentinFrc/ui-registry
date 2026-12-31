import { GuideTimeoutError, runBounded } from "./async.js";
import { matchRoute } from "./guide.js";
import type { Navigation } from "./navigation.js";
import { type ManagerDefaults, resolveEntryOptions } from "./options.js";
import type { Registry } from "./registry.js";
import {
  currentEntry,
  type LifecyclePhase,
  type RunInternal,
  StageError,
  type Transition,
} from "./run.js";
import type { Targets } from "./targets.js";
import type { GuideEntry, GuideManager, Hook, HookContext } from "./types.js";

interface HookRunnerOptions {
  defaults: ManagerDefaults;
  getManager: () => GuideManager;
  navigation: Navigation;
  registry: Registry;
  targets: Targets;
}

/**
 * Runs the stages that can fail: hooks (entry and local, §7) and routes.
 * Every failure is a `StageError`.
 *
 * @internal
 */
export const createHookRunner = ({
  defaults,
  getManager,
  navigation,
  registry,
  targets,
}: HookRunnerOptions) => {
  const entryOptions = (run: RunInternal, entry: GuideEntry) =>
    resolveEntryOptions(entry, run.guide, defaults);

  const hookContext = (
    run: RunInternal,
    transition: Transition,
    signal: AbortSignal
  ): HookContext => {
    const to = run.entries[transition.to] as GuideEntry;
    const { waitTimeout } = entryOptions(run, to);
    return {
      guide: run.guide,
      from: run.entries[transition.from]?.step ?? null,
      to: to.step,
      direction: transition.direction,
      signal,
      navigate: (path) => navigation.navigate(path, waitTimeout, signal),
      pathname: navigation.pathname,
      waitFor: (target, timeout = waitTimeout) =>
        targets.waitForTarget(target, timeout, signal),
      manager: getManager(),
    };
  };

  const runHook = async (
    hook: Hook | undefined,
    phase: LifecyclePhase,
    run: RunInternal,
    transition: Transition,
    entry: GuideEntry
  ) => {
    if (!hook) {
      return;
    }
    try {
      await runBounded(
        (signal) => hook(hookContext(run, transition, signal)),
        entryOptions(run, entry).hookTimeout,
        transition.signal
      );
    } catch (error) {
      throw new StageError(
        error instanceof GuideTimeoutError ? "timeout" : phase,
        error,
        entry
      );
    }
  };

  const runLocalHooks = async (
    phase: LifecyclePhase,
    run: RunInternal,
    transition: Transition,
    entry: GuideEntry
  ) => {
    for (const hooks of registry.lifecyclesOf(entry.step.id)) {
      await runHook(hooks[phase], phase, run, transition, entry);
    }
  };

  const ensureRoute = async (
    run: RunInternal,
    transition: Transition,
    entry: GuideEntry
  ) => {
    const { route } = entry;
    if (route === undefined || matchRoute(route, navigation.pathname)) {
      return;
    }
    try {
      if (typeof route !== "string") {
        throw new Error(
          `Pathname "${navigation.pathname}" does not match the route of step "${entry.step.id}".`
        );
      }
      await navigation.navigate(
        route,
        entryOptions(run, entry).waitTimeout,
        transition.signal
      );
    } catch (error) {
      throw new StageError("route", error, entry);
    }
  };

  /** `beforeLeave` then `afterLeave` of the active step, local then entry (§8). */
  const cleanupHooks = async (
    run: RunInternal,
    onError: (failure: StageError) => void
  ) => {
    const entry = currentEntry(run);
    if (!entry) {
      return;
    }
    const t: Transition = {
      from: run.current,
      to: run.current,
      direction: "forward",
      signal: new AbortController().signal,
      attempt: 1,
      left: true,
    };
    const local = registry.lifecyclesOf(entry.step.id);
    const steps: [Hook | undefined, LifecyclePhase][] = [
      ...local.map((hooks): [Hook | undefined, LifecyclePhase] => [
        hooks.beforeLeave,
        "beforeLeave",
      ]),
      [entry.beforeLeave, "beforeLeave"],
      ...local.map((hooks): [Hook | undefined, LifecyclePhase] => [
        hooks.afterLeave,
        "afterLeave",
      ]),
      [entry.afterLeave, "afterLeave"],
    ];
    for (const [hook, phase] of steps) {
      try {
        await runHook(hook, phase, run, t, entry);
      } catch (failure) {
        onError(failure as StageError);
      }
    }
  };

  return { cleanupHooks, ensureRoute, runHook, runLocalHooks };
};

export type HookRunner = ReturnType<typeof createHookRunner>;
