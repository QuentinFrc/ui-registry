// @vitest-environment jsdom

import { act, render, screen } from "@testing-library/react";
import { createContext, type ReactNode, use } from "react";
import { describe, expect, it, vi } from "vitest";
import { defineGuide } from "../../src/guide.js";
import { internalsOf } from "../../src/internals.js";
import {
  type FrameContext,
  type GuideContext,
  GuideFrame,
  GuideRoot,
  type UseGuideAnchorOptions,
  useGuideAnchor,
} from "../../src/react/index.js";
import { createGuideStep } from "../../src/step.js";
import type { GuideManager, GuideStep, HookContext } from "../../src/types.js";
import {
  createManager,
  FLOATING,
  RECT,
  rectAttr,
  runOf,
  settle,
  tour,
  warned,
} from "./helpers.js";

const a = createGuideStep({ id: "a" });
const b = createGuideStep({ id: "b" });

const Frame = () => (
  <GuideFrame>
    {(frame: FrameContext) => (
      <section
        {...frame.floatingProps}
        data-rect={rectAttr(FLOATING)}
        data-testid={`frame-${frame.guide.id}`}
      >
        <frame.Content />
      </section>
    )}
  </GuideFrame>
);

interface TargetProps {
  children?: ReactNode;
  options?: UseGuideAnchorOptions;
  rect?: string;
  step?: GuideStep;
}

/** A target element anchored on `step` (default `a`). */
const Target = ({ step = a, options, rect, children }: TargetProps) => {
  const { ref, portal } = useGuideAnchor(step, options);
  return (
    <div>
      <button
        data-rect={rect ?? rectAttr(RECT)}
        data-testid={`target-${step.id}`}
        ref={ref}
        type="button"
      >
        {step.id}
      </button>
      {children}
      {portal}
    </div>
  );
};

const hello = (ctx: GuideContext) => (
  <p id={ctx.ids.title}>
    {`hello ${ctx.step.id} ${ctx.index + 1}/${ctx.total}`}
  </p>
);

const App = ({
  manager,
  children,
}: {
  manager: GuideManager;
  children: ReactNode;
}) => (
  <GuideRoot manager={manager}>
    {children}
    <Frame />
  </GuideRoot>
);

const start = async (manager: GuideManager, guideId = "tour") => {
  act(() => {
    manager.start(guideId);
  });
  await settle();
};

describe("useGuideAnchor: content", () => {
  it("renders the content with its context in the Frame", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    render(
      <App manager={manager}>
        <Target options={{ content: hello }} />
      </App>
    );
    await start(manager);
    const frame = screen.getByTestId("frame-tour");
    expect(frame.textContent).toBe("hello a 1/1");
    expect(frame.getAttribute("aria-labelledby")).toBe(
      frame.querySelector("p")?.id
    );
  });

  it("waits for the content: the step is not active before it registers", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    const unregister = internalsOf(manager).registerAnchor(
      "a",
      (() => {
        const element = document.createElement("div");
        element.setAttribute("data-rect", rectAttr(RECT));
        document.body.append(element);
        return element;
      })(),
      { content: true }
    );
    render(<App manager={manager}>{null}</App>);
    await start(manager);
    expect(runOf(manager, "tour")?.status).toBe("transitioning");
    unregister();
    const view = render(
      <GuideRoot manager={manager}>
        <Target options={{ content: hello }} />
      </GuideRoot>
    );
    await settle();
    expect(runOf(manager, "tour")?.status).toBe("active");
    view.unmount();
  });
});

describe("useGuideAnchor: latest content", () => {
  it("calls content with the context and keeps the latest version while active", async () => {
    const { manager } = await createManager({ guides: [tour([a, b])] });
    const Counter = ({ count }: { count: number }) => (
      <Target
        options={{
          content: (ctx) => <p>{`${ctx.step.id} count ${count}`}</p>,
        }}
      />
    );
    const view = render(
      <App manager={manager}>
        <Counter count={1} />
        <Target options={{ content: hello }} step={b} />
      </App>
    );
    await start(manager);
    expect(screen.getByTestId("frame-tour").textContent).toBe("a count 1");
    view.rerender(
      <App manager={manager}>
        <Counter count={2} />
        <Target options={{ content: hello }} step={b} />
      </App>
    );
    expect(screen.getByTestId("frame-tour").textContent).toBe("a count 2");
  });

  it("does not reach the Frame while its step is not active", async () => {
    const { manager } = await createManager({ guides: [tour([a, b])] });
    const renderB = vi.fn(() => <p>b</p>);
    const view = render(
      <App manager={manager}>
        <Target options={{ content: hello }} />
        <Target options={{ content: renderB }} step={b} />
      </App>
    );
    await start(manager);
    view.rerender(
      <App manager={manager}>
        <Target options={{ content: hello }} />
        <Target options={{ content: () => renderB() }} step={b} />
      </App>
    );
    expect(renderB).not.toHaveBeenCalled();
    expect(screen.getByTestId("frame-tour").textContent).toBe("hello a 1/2");
  });
});

describe("useGuideAnchor: context actions", () => {
  it("next, prev and end act on the content's own guide only", async () => {
    const { manager } = await createManager({
      guides: [tour([a, b]), defineGuide({ id: "other", steps: [b] })],
    });
    const contexts: GuideContext[] = [];
    const content = (ctx: GuideContext) => {
      contexts.push(ctx);
      return ctx.step.id;
    };
    render(
      <App manager={manager}>
        <Target options={{ content }} />
        <Target options={{ content }} step={b} />
      </App>
    );
    await start(manager);
    const stale = contexts.at(-1) as GuideContext;
    act(() => stale.next());
    await settle();
    expect(runOf(manager, "tour")?.step?.id).toBe("b");
    act(() => stale.prev());
    await settle();
    expect(runOf(manager, "tour")?.step?.id).toBe("a");
    act(() => {
      manager.start("other", { replace: true });
    });
    await settle();
    act(() => {
      stale.next();
      stale.prev();
      stale.end();
    });
    await settle();
    expect(runOf(manager, "other")).toMatchObject({
      status: "active",
      step: { id: "b" },
    });
  });
});

describe("useGuideAnchor: portal", () => {
  const Local = createContext("outside");
  const LocalHint = ({ ctx }: { ctx: GuideContext }) => (
    <p>{`${use(Local)} ${ctx.step.id}`}</p>
  );

  it("renders the content locally and portals it into the Frame outlet", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    const portals: ReactNode[] = [];
    const Anchored = () => {
      const { ref, portal } = useGuideAnchor(a, {
        portal: true,
        content: (ctx) => <LocalHint ctx={ctx} />,
      });
      portals.push(portal);
      return (
        <>
          <input data-rect={rectAttr(RECT)} ref={ref} />
          {portal}
        </>
      );
    };
    render(
      <App manager={manager}>
        <Local value="inside">
          <Anchored />
        </Local>
      </App>
    );
    expect(portals.at(-1)).toBeNull();
    await start(manager);
    const outlet = screen
      .getByTestId("frame-tour")
      .querySelector("[data-guide-outlet]");
    expect(outlet?.textContent).toBe("inside a");
    expect(portals.at(-1)).not.toBeNull();
    expect(warned("is not rendered")).toBe(false);

    act(() => {
      manager.end();
    });
    await settle();
    expect(portals.at(-1)).toBeNull();
  });
});

describe("useGuideAnchor: anchors", () => {
  it("registers every element the ref is set on", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    const Double = ({ both }: { both: boolean }) => {
      const { ref } = useGuideAnchor(a, { content: hello });
      return (
        <>
          <span data-rect={rectAttr(RECT)} ref={ref} />
          {both ? (
            <span data-rect={rectAttr({ ...RECT, y: 400 })} ref={ref} />
          ) : null}
        </>
      );
    };
    const view = render(
      <App manager={manager}>
        <Double both />
      </App>
    );
    await start(manager);
    expect(manager.getLayout()?.rects).toEqual([RECT, { ...RECT, y: 400 }]);
    view.rerender(
      <App manager={manager}>
        <Double both={false} />
      </App>
    );
    await settle();
    expect(manager.getLayout()?.rects).toEqual([RECT]);
  });

  it("keeps the step active when an inline ref is attached again on each render", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    let renders = 0;
    const Inline = ({ label }: { label: string }) => {
      const { ref } = useGuideAnchor(a, { content: () => label });
      renders += 1;
      if (renders > 20) {
        throw new Error("The anchor re-renders in a loop.");
      }
      return (
        <span data-rect={rectAttr(RECT)} ref={(element) => ref(element)} />
      );
    };
    const view = render(
      <App manager={manager}>
        <Inline label="first" />
      </App>
    );
    await start(manager);
    expect(runOf(manager, "tour")?.status).toBe("active");
    const statuses: unknown[] = [];
    manager.subscribe(() => statuses.push(manager.getState().run?.status));
    view.rerender(
      <App manager={manager}>
        <Inline label="second" />
      </App>
    );
    await settle();
    expect(statuses).toEqual([]);
    expect(screen.getByTestId("frame-tour").textContent).toBe("second");
  });

  it("anchors two steps on the same element, each with its content", async () => {
    const { manager } = await createManager({
      guides: [tour([a]), defineGuide({ id: "other", steps: [b] })],
    });
    const Shared = () => {
      const { ref: refA } = useGuideAnchor(a, { content: () => "for a" });
      const { ref: refB } = useGuideAnchor(b, { content: () => "for b" });
      const ref = (element: Element | null) => {
        const cleanups = [refA(element), refB(element)];
        return () => {
          for (const cleanup of cleanups) {
            cleanup?.();
          }
        };
      };
      return <span data-rect={rectAttr(RECT)} ref={ref} />;
    };
    render(
      <App manager={manager}>
        <Shared />
      </App>
    );
    await start(manager);
    expect(screen.getByTestId("frame-tour").textContent).toBe("for a");
    act(() => {
      manager.start("other", { replace: true });
    });
    await settle();
    expect(screen.getByTestId("frame-other").textContent).toBe("for b");
  });

  it("registers only the anchor without content (empty outlet)", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    render(
      <App manager={manager}>
        <Target />
      </App>
    );
    await start(manager);
    expect(runOf(manager, "tour")?.status).toBe("active");
    expect(screen.getByTestId("frame-tour").textContent).toBe("");
    expect(warned('Step "a" is active without content')).toBe(true);
  });

  it("registers nothing while disabled", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    const beforeEnter = vi.fn();
    const Toggle = ({ enabled }: { enabled: boolean }) => (
      <Target
        options={{ content: hello, enabled, lifecycle: { beforeEnter } }}
      />
    );
    const view = render(
      <App manager={manager}>
        <Toggle enabled={false} />
      </App>
    );
    await start(manager);
    expect(runOf(manager, "tour")?.status).toBe("transitioning");
    expect(internalsOf(manager).getContent("a")).toBeUndefined();
    view.rerender(
      <App manager={manager}>
        <Toggle enabled />
      </App>
    );
    await settle();
    expect(runOf(manager, "tour")?.status).toBe("active");
    expect(beforeEnter).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("frame-tour").textContent).toBe("hello a 1/1");
  });
});

describe("useGuideAnchor: lifecycle", () => {
  it("registers local hooks and calls their latest version", async () => {
    const { manager } = await createManager({ guides: [tour([a, b])] });
    const calls: string[] = [];
    const hook =
      (name: string) =>
      ({ from, to, direction }: HookContext) => {
        calls.push(`${name} ${from?.id ?? "-"}>${to.id} ${direction}`);
      };
    const Hooked = ({ version }: { version: number }) => (
      <Target
        options={{
          content: hello,
          lifecycle: {
            beforeEnter: hook(`v${version}.beforeEnter`),
            afterEnter: hook(`v${version}.afterEnter`),
            beforeLeave: hook(`v${version}.beforeLeave`),
            afterLeave: hook(`v${version}.afterLeave`),
          },
        }}
      />
    );
    const view = render(
      <App manager={manager}>
        <Hooked version={1} />
        <Target options={{ content: hello }} step={b} />
      </App>
    );
    await start(manager);
    view.rerender(
      <App manager={manager}>
        <Hooked version={2} />
        <Target options={{ content: hello }} step={b} />
      </App>
    );
    act(() => {
      manager.next();
    });
    await settle();
    expect(calls).toEqual([
      "v1.beforeEnter ->a forward",
      "v1.afterEnter ->a forward",
      "v2.beforeLeave a>b forward",
      "v2.afterLeave a>b forward",
    ]);
  });

  it("re-registers when the set of hooks changes, and unregisters on unmount", async () => {
    const { manager } = await createManager({ guides: [tour([a])] });
    const register = vi.spyOn(internalsOf(manager), "registerLifecycle");
    const afterEnter = vi.fn();
    const view = render(
      <GuideRoot manager={manager}>
        <Target options={{ lifecycle: { beforeEnter: vi.fn() } }} />
      </GuideRoot>
    );
    view.rerender(
      <GuideRoot manager={manager}>
        <Target options={{ lifecycle: { beforeEnter: vi.fn() } }} />
      </GuideRoot>
    );
    expect(register).toHaveBeenCalledTimes(1);
    view.rerender(
      <GuideRoot manager={manager}>
        <Target options={{ lifecycle: { afterEnter } }} />
      </GuideRoot>
    );
    expect(register).toHaveBeenCalledTimes(2);
    expect(Object.keys(register.mock.calls[1]?.[1] ?? {})).toEqual([
      "afterEnter",
    ]);
    view.rerender(
      <GuideRoot manager={manager}>
        <Target options={{ lifecycle: {} }} />
      </GuideRoot>
    );
    await start(manager);
    expect(afterEnter).not.toHaveBeenCalled();
  });
});
