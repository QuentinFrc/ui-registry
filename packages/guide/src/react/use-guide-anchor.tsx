import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { warn } from "../dev.js";
import { internalsOf } from "../internals.js";
import type { GuideState, GuideStep, Hook, StepLifecycle } from "../types.js";
import {
  type ActiveRun,
  createContentSlot,
  createGuideContext,
  useGuideRoot,
  useGuideState,
} from "./store.js";
import type {
  GuideAnchor,
  GuideContent,
  GuideContext,
  UseGuideAnchorOptions,
} from "./types.js";

const PHASES = [
  "beforeLeave",
  "beforeEnter",
  "afterLeave",
  "afterEnter",
] as const satisfies readonly (keyof StepLifecycle)[];

const noOutlet = (): null => null;

/** Content rendered in the anchor's tree, portaled into the Frame outlet. */
const PortalContent = ({
  content,
  ctx,
  mounted,
}: {
  content: GuideContent;
  ctx: GuideContext;
  mounted: RefObject<boolean>;
}) => {
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, [mounted]);
  return content(ctx);
};

/**
 * Anchors a step on elements of this component and gives it its content.
 *
 * - `ref`: callback ref with cleanup, can be set on several elements.
 * - `content` is called with the context; its latest version reaches the
 *   Frame while the step is active.
 * - `portal: true`: the content is rendered here (local providers) and
 *   portaled into the Frame's outlet; `portal` is `null` off the active step.
 * - `lifecycle`: local hooks, `enabled: false`: nothing is registered.
 */
export const useGuideAnchor = (
  step: GuideStep,
  options: UseGuideAnchorOptions = {}
): GuideAnchor => {
  const { manager, idPrefix } = useGuideRoot("useGuideAnchor");
  const internals = internalsOf(manager);
  const { content, lifecycle, portal = false, enabled = true } = options;
  const stepId = step.id;
  const hasContent = content !== undefined;
  const [slot] = useState(createContentSlot);

  const selectActive = useCallback(
    (state: GuideState) =>
      state.run?.status === "active" && state.run.step?.id === stepId
        ? (state.run as ActiveRun)
        : null,
    [stepId]
  );
  const run = useGuideState(manager, selectActive);
  const active = run !== null;

  // Latest content: always kept, the Frame is notified only while active.
  useLayoutEffect(() => {
    const changed = slot.content !== content || slot.portal !== portal;
    slot.content = content;
    slot.portal = portal;
    if (active && changed) {
      slot.notify();
    }
  });

  useLayoutEffect(() => {
    if (!(enabled && hasContent)) {
      return;
    }
    return internals.registerContent(stepId, slot);
  }, [internals, stepId, enabled, hasContent, slot]);

  // Local lifecycle: stable registration, latest hooks called.
  const latestLifecycle = useRef(lifecycle);
  useLayoutEffect(() => {
    latestLifecycle.current = lifecycle;
  });
  const phases = PHASES.filter((phase) => lifecycle?.[phase]).join(",");
  useLayoutEffect(() => {
    if (!(enabled && phases)) {
      return;
    }
    const hooks: StepLifecycle = {};
    for (const phase of phases.split(",") as (keyof StepLifecycle)[]) {
      const hook: Hook = (ctx) => latestLifecycle.current?.[phase]?.(ctx);
      hooks[phase] = hook;
    }
    return internals.registerLifecycle(stepId, hooks);
  }, [internals, stepId, enabled, phases]);

  const ref = useCallback(
    (element: Element | null) => {
      if (!(element && enabled)) {
        return;
      }
      return internals.registerAnchor(stepId, element, { content: hasContent });
    },
    [internals, stepId, enabled, hasContent]
  );

  // Portal mode.
  const outlet = useSyncExternalStore(slot.subscribe, slot.getOutlet, noOutlet);
  const ctx = useMemo(
    () => (run ? createGuideContext(manager, run, idPrefix) : null),
    [manager, run, idPrefix]
  );
  const mounted = useRef(false);
  const portalNode =
    portal && enabled && content && ctx && outlet
      ? createPortal(
          <PortalContent content={content} ctx={ctx} mounted={mounted} />,
          outlet
        )
      : null;
  const expectsPortal = portalNode !== null;

  useEffect(() => {
    // The portal's own layout effect ran first when it is rendered.
    if (expectsPortal && !mounted.current) {
      warn(
        `useGuideAnchor("${stepId}", { portal: true }): the returned \`portal\` is not rendered while the step is active. Render it in the component: \`{portal}\`.`
      );
    }
  }, [expectsPortal, stepId]);

  return { ref, portal: portalNode };
};
