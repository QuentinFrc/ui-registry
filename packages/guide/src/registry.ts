import type { AnchorOptions } from "./internals.js";
import type { StepLifecycle } from "./types.js";

const once = (fn: () => void): (() => void) => {
  let called = false;
  return () => {
    if (!called) {
      called = true;
      fn();
    }
  };
};

/**
 * What components register for the steps: anchors, contents, local hooks.
 *
 * @internal
 */
export const createRegistry = (onChange: (stepId: string) => void) => {
  const listeners = new Set<() => void>();
  const anchors = new Map<string, Map<Element, AnchorOptions>>();
  const contents = new Map<string, { entry: unknown }[]>();
  const lifecycles = new Map<string, StepLifecycle[]>();

  const notify = (stepId: string) => {
    for (const listener of [...listeners]) {
      listener();
    }
    onChange(stepId);
  };

  const registerAnchor = (
    stepId: string,
    element: Element,
    anchorOptions: AnchorOptions = {}
  ) => {
    const registered = anchors.get(stepId) ?? new Map<Element, AnchorOptions>();
    anchors.set(stepId, registered);
    registered.set(element, anchorOptions);
    notify(stepId);
    return once(() => {
      registered.delete(element);
      if (registered.size === 0) {
        anchors.delete(stepId);
      }
      notify(stepId);
    });
  };

  const registerContent = (stepId: string, entry: unknown) => {
    const stack = contents.get(stepId) ?? [];
    contents.set(stepId, stack);
    const slot = { entry };
    stack.push(slot);
    notify(stepId);
    return once(() => {
      stack.splice(stack.indexOf(slot), 1);
      if (stack.length === 0) {
        contents.delete(stepId);
      }
      notify(stepId);
    });
  };

  const registerLifecycle = (stepId: string, hooks: StepLifecycle) => {
    const list = lifecycles.get(stepId) ?? [];
    lifecycles.set(stepId, list);
    list.push(hooks);
    return once(() => {
      list.splice(list.indexOf(hooks), 1);
      if (list.length === 0) {
        lifecycles.delete(stepId);
      }
    });
  };

  return {
    registerAnchor,
    registerContent,
    registerLifecycle,
    /** Notified when an anchor or a content is (un)registered. */
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Elements anchored on a step; `null` without any (its `target` applies). */
    anchorsOf: (stepId: string): Element[] | null => {
      const registered = anchors.get(stepId);
      return registered ? [...registered.keys()] : null;
    },
    /** Latest content registered for a step. */
    contentOf: (stepId: string): unknown => contents.get(stepId)?.at(-1)?.entry,
    /** One of the step's anchors comes with a content. */
    expectsContent: (stepId: string): boolean =>
      [...(anchors.get(stepId)?.values() ?? [])].some(
        (anchor) => anchor.content === true
      ),
    hasContent: (stepId: string): boolean => contents.has(stepId),
    lifecyclesOf: (stepId: string): StepLifecycle[] => [
      ...(lifecycles.get(stepId) ?? []),
    ],
  };
};

export type Registry = ReturnType<typeof createRegistry>;
