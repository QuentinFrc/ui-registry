import type { ReactNode } from "react";
import { describe, expectTypeOf, it } from "vitest";
import {
  type FrameContext,
  type GuideContext,
  useGuide,
  useGuideAnchor,
  type WithGuideContext,
} from "../../src/react/index.js";
import { createGuideStep } from "../../src/step.js";
import type { GuideRun, GuideState } from "../../src/types.js";

const step = createGuideStep({ id: "a" });
const WithCount = ({ ctx, count }: WithGuideContext<{ count: number }>) => (
  <p>{`${ctx.index} ${count}`}</p>
);
const content = (ctx: GuideContext): ReactNode => ctx.step.id;

describe("WithGuideContext", () => {
  it("adds ctx to the props", () => {
    expectTypeOf<WithGuideContext>().toEqualTypeOf<
      object & { ctx: GuideContext }
    >();
    expectTypeOf<WithGuideContext<{ count: number }>>().toEqualTypeOf<
      { count: number } & { ctx: GuideContext }
    >();
    expectTypeOf<
      WithGuideContext<{ count: number }>["count"]
    >().toEqualTypeOf<number>();
  });
});

describe("useGuideAnchor options", () => {
  it("accepts a content function, or no content", () => {
    useGuideAnchor(step, { content });
    useGuideAnchor(step, {
      content: (ctx) => <WithCount count={1} ctx={ctx} />,
    });
    useGuideAnchor(step, { portal: true, content, enabled: false });
    useGuideAnchor(step, { lifecycle: { beforeEnter: () => undefined } });
    useGuideAnchor(step);
  });

  it("requires a function of the context returning a node", () => {
    // @ts-expect-error a component takes props: use (ctx) => <WithCount … />
    useGuideAnchor(step, { content: WithCount });
    // @ts-expect-error content returns a node
    useGuideAnchor(step, { content: (ctx: GuideContext) => ({ ctx }) });
  });

  it("returns a callback ref and a portal node", () => {
    const anchor = useGuideAnchor(step, { content });
    expectTypeOf(anchor.portal).toEqualTypeOf<ReactNode>();
    expectTypeOf(anchor.ref).parameter(0).toEqualTypeOf<Element | null>();
  });
});

describe("useGuide", () => {
  it("types the state from the selector", () => {
    expectTypeOf(useGuide().state).toEqualTypeOf<GuideState>();
    expectTypeOf(
      useGuide((state) => state.run).state
    ).toEqualTypeOf<GuideRun | null>();
    expectTypeOf(useGuide().start).returns.toEqualTypeOf<boolean>();
  });
});

describe("FrameContext", () => {
  it("extends the guide context", () => {
    expectTypeOf<FrameContext>().toExtend<GuideContext>();
    expectTypeOf<FrameContext["run"]>().toEqualTypeOf<GuideRun>();
    expectTypeOf<
      FrameContext["floatingProps"]["role"]
    >().toEqualTypeOf<"dialog">();
    expectTypeOf<
      FrameContext["floatingProps"]["tabIndex"]
    >().toEqualTypeOf<-1>();
  });
});
