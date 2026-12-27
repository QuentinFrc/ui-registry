import { useMemo } from "react";
import type { GuideState } from "../types.js";
import { useGuideRoot, useGuideState } from "./store.js";
import type { GuideActions, UseGuideResult } from "./types.js";

const identity = (state: GuideState): GuideState => state;

/**
 * The manager's state (or a slice of it, with `selector`) and its actions.
 * Re-renders when the selected value changes (`Object.is`).
 */
export function useGuide(): UseGuideResult<GuideState>;
export function useGuide<T>(
  selector: (state: GuideState) => T
): UseGuideResult<T>;
export function useGuide<T>(
  selector?: (state: GuideState) => T
): UseGuideResult<T | GuideState> {
  const { manager } = useGuideRoot("useGuide");
  const state = useGuideState<T | GuideState>(manager, selector ?? identity);
  const actions = useMemo<GuideActions>(
    () => ({
      start: (guideId, options) => manager.start(guideId, options),
      next: () => manager.next(),
      prev: () => manager.prev(),
      goTo: (stepId) => manager.goTo(stepId),
      end: (reason) => manager.end(reason),
      dismiss: (guideId) => manager.dismiss(guideId),
      resetRecord: (guideId) => manager.resetRecord(guideId),
    }),
    [manager]
  );
  return useMemo(() => ({ ...actions, state }), [actions, state]);
}
