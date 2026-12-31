import { describe, expect, it } from "vitest";
import { defineGuide } from "../src/guide.js";
import {
  createFakeDriver,
  eventsOf,
  flush,
  mountedSteps,
  runOf,
  setup,
} from "./helpers.js";

const exclusiveSetup = (options: { lock?: boolean } = {}) => {
  const fake = createFakeDriver();
  const [a, b] = mountedSteps(fake, "a", "b");
  const guides = [
    defineGuide({ id: "tour", steps: [a, b] }),
    defineGuide({ id: "other", steps: [b] }),
  ];
  return setup({ guides, fake, scroll: { lock: options.lock } });
};

describe("manager exclusivity", () => {
  it("allows a single run at a time", async () => {
    const { manager } = await exclusiveSetup();
    expect(manager.start("tour")).toBe(true);
    expect(manager.start("other")).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('the guide "tour" is running')
    );
  });

  it("replaces the run with `replace`", async () => {
    const { manager, events } = await exclusiveSetup();
    manager.start("tour");
    await flush();
    expect(manager.start("other", { replace: true })).toBe(true);
    await flush();
    expect(manager.getState().run?.guide.id).toBe("other");
    expect(eventsOf(events, "end")).toEqual([
      { type: "end", guideId: "tour", stepId: "a", reason: "replaced" },
    ]);
    expect(manager.getState().records.tour).toMatchObject({
      status: "in-progress",
      stepId: "a",
    });
  });

  it("scrolls, takes and restores the focus", async () => {
    const { manager, fake } = await exclusiveSetup();
    manager.start("tour");
    await flush();
    expect(fake.calls.scroll).toHaveLength(1);
    expect(fake.calls.capture).toBe(1);
    expect(fake.calls.lock).toBe(0);
    manager.end();
    await flush();
    expect(fake.calls.restore).toBe(1);
  });

  it("locks the scroll during a run when `scroll.lock`", async () => {
    const { manager, fake } = await exclusiveSetup({ lock: true });
    manager.start("tour");
    await flush();
    expect(fake.calls.lock).toBe(1);
    manager.end("completed");
    await flush();
    expect(fake.calls.unlock).toBe(1);
  });

  it("ignores scroll failures", async () => {
    const { manager, fake } = await exclusiveSetup();
    fake.setScroll(() => Promise.reject(new Error("no scroll")));
    manager.start("tour");
    await flush();
    expect(runOf(manager, "tour")?.status).toBe("active");
  });

  it("hands the focus restore and scroll unlock over to a replacing run", async () => {
    const { manager, fake } = await exclusiveSetup({ lock: true });
    manager.start("tour");
    await flush();
    manager.start("other", { replace: true });
    await flush();
    expect(fake.calls).toMatchObject({
      capture: 1,
      lock: 1,
      restore: 0,
      unlock: 0,
    });
    manager.end();
    await flush();
    expect(fake.calls).toMatchObject({ restore: 1, unlock: 1 });
  });

  it("hands them over to a run started during a slow cleanup", async () => {
    const fake = createFakeDriver();
    const [a, b] = mountedSteps(fake, "a", "b");
    let finishCleanup: (() => void) | undefined;
    const guides = [
      defineGuide({
        id: "tour",
        steps: [
          {
            step: a,
            afterLeave: () =>
              new Promise<void>((resolve) => {
                finishCleanup = resolve;
              }),
          },
        ],
      }),
      defineGuide({ id: "other", steps: [b] }),
    ];
    const { manager } = await setup({ guides, fake, scroll: { lock: true } });
    manager.start("tour");
    await flush();
    manager.end("completed");
    expect(manager.start("other")).toBe(true);
    finishCleanup?.();
    await flush();
    expect(fake.calls).toMatchObject({ capture: 1, lock: 1, unlock: 0 });
    manager.end();
    await flush();
    expect(fake.calls).toMatchObject({ restore: 1, unlock: 1 });
  });

  it("restarting a guide during its cleanup keeps one run and the new record", async () => {
    const fake = createFakeDriver();
    const [a] = mountedSteps(fake, "a");
    let finishCleanup: (() => void) | undefined;
    const guide = defineGuide({
      id: "tour",
      steps: [
        {
          step: a,
          beforeLeave: () =>
            new Promise<void>((resolve) => {
              finishCleanup = resolve;
            }),
        },
      ],
    });
    const { manager, events } = await setup({ guides: [guide], fake });
    manager.start("tour");
    await flush();
    manager.end();
    expect(manager.start("tour")).toBe(true);
    expect(manager.getState().run?.guide.id).toBe("tour");
    await flush();
    finishCleanup?.();
    await flush();
    expect(manager.getState().run?.guide.id).toBe("tour");
    expect(runOf(manager, "tour")?.status).toBe("active");
    expect(manager.getState().records.tour).toMatchObject({
      status: "in-progress",
      stepId: "a",
    });
    expect(eventsOf(events, "end")).toEqual([
      { type: "end", guideId: "tour", stepId: "a", reason: "dismissed" },
    ]);
  });

  it("has no run once the newer one ends, even while the one it replaced is still cleaning up", async () => {
    const fake = createFakeDriver();
    const [a, b] = mountedSteps(fake, "a", "b");
    let finishCleanup: (() => void) | undefined;
    const { manager, events } = await setup({
      guides: [
        defineGuide({
          id: "tour",
          steps: [
            {
              step: a,
              beforeLeave: () =>
                new Promise<void>((resolve) => {
                  finishCleanup = resolve;
                }),
            },
          ],
        }),
        defineGuide({ id: "other", steps: [b] }),
      ],
      fake,
    });
    manager.start("tour");
    await flush();
    manager.start("other", { replace: true });
    await flush();
    expect(manager.getState().run?.guide.id).toBe("other");
    manager.end("completed");
    await flush();
    expect(manager.getState().run).toBeNull();
    finishCleanup?.();
    await flush();
    expect(manager.getState().run).toBeNull();
    expect(eventsOf(events, "end").map((event) => event.guideId)).toEqual([
      "other",
      "tour",
    ]);
  });
});
