import { callAsync, waitUntil } from "./async.js";
import { warn } from "./dev.js";
import { matchRoute } from "./guide.js";
import type { GuideRouter } from "./types.js";

/**
 * The app's router and the pathname it last pushed.
 *
 * @internal
 */
export const createNavigation = () => {
  let router: GuideRouter | null = null;
  let pathname = "";
  const listeners = new Set<() => void>();

  const subscribe = (notify: () => void) => {
    listeners.add(notify);
    return () => {
      listeners.delete(notify);
    };
  };

  const navigate = async (
    path: string,
    timeout: number,
    signal: AbortSignal
  ) => {
    if (matchRoute(path, pathname)) {
      return;
    }
    const current = router;
    if (!current) {
      warn(`Cannot navigate to "${path}": no router configured.`);
      throw new Error("No router configured: call `manager.setRouter()`.");
    }
    // The wait starts with the navigation: a `navigate` promise that never
    // settles is still bounded by `timeout`, and its rejection fails the wait.
    const failure = new AbortController();
    callAsync(() => current.navigate(path)).catch((error: unknown) =>
      failure.abort(error)
    );
    const reached = await waitUntil(
      () => matchRoute(path, pathname),
      subscribe,
      timeout,
      AbortSignal.any([signal, failure.signal])
    );
    if (!reached) {
      // Not a `GuideTimeoutError`: inside a hook, that one means the hook's
      // own `hookTimeout` (phase "timeout").
      throw new Error(
        `Pathname did not match "${path}" within ${timeout} ms of navigating.`
      );
    }
  };

  return {
    get pathname() {
      return pathname;
    },
    /** Navigates when needed, resolves once the pathname matches. */
    navigate,
    setRouter: (next: GuideRouter | null) => {
      router = next;
      if (!next) {
        return;
      }
      pathname = next.pathname;
      for (const notify of [...listeners]) {
        notify();
      }
    },
  };
};

export type Navigation = ReturnType<typeof createNavigation>;
