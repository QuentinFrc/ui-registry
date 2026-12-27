import { useId, useLayoutEffect, useMemo, useRef } from "react";
import type { GuideRouter } from "../types.js";
import { GuideRootContext, type GuideRootValue } from "./store.js";
import type { GuideRootProps } from "./types.js";

/**
 * Provides the manager to the hooks and pushes the router into it
 * (`setRouter`), again on each new pathname. The manager itself lives outside
 * of React: unmounting the root does not destroy it.
 */
export const GuideRoot = ({ manager, router, children }: GuideRootProps) => {
  const idPrefix = useId();
  const latest = useRef(router);
  const hasRouter = router !== undefined && router !== null;
  const pathname = router?.pathname;

  useLayoutEffect(() => {
    latest.current = router;
  });

  useLayoutEffect(() => {
    if (pathname === undefined) {
      return;
    }
    // Adapters are usually re-created on every render: the latest one is
    // read when navigating, and only a new pathname pushes the router again.
    manager.setRouter({
      pathname,
      navigate: (path) => (latest.current as GuideRouter).navigate(path),
    });
  }, [manager, pathname]);

  useLayoutEffect(() => {
    if (hasRouter) {
      return () => manager.setRouter(null);
    }
  }, [manager, hasRouter]);

  const value = useMemo<GuideRootValue>(
    () => ({ manager, idPrefix }),
    [manager, idPrefix]
  );
  return <GuideRootContext value={value}>{children}</GuideRootContext>;
};
