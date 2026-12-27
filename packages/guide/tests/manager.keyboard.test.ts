import { describe, expect, it } from "vitest";
import { defineGuide } from "../src/guide.js";
import {
  createFakeDriver,
  flush,
  mountedSteps,
  runOf,
  setup,
} from "./helpers.js";

const keyboardSetup = (keyboard?: boolean) => {
  const fake = createFakeDriver();
  const [a, b] = mountedSteps(fake, "a", "b");
  const guides = [defineGuide({ id: "tour", steps: [a, b] })];
  return setup({ guides, fake, keyboard });
};

describe("manager keyboard", () => {
  it("is idle without runs", async () => {
    const { fake, manager } = await keyboardSetup();
    expect(fake.keysBound).toBe(false);
    manager.start("tour");
    expect(fake.keysBound).toBe(true);
    manager.end("tour");
    await flush();
    expect(fake.keysBound).toBe(false);
    expect(fake.press("Escape")).toBe(false);
  });

  it("handles Escape and arrows globally", async () => {
    const { fake, manager } = await keyboardSetup();
    manager.start("tour");
    await flush();
    expect(fake.press("ArrowRight")).toBe(true);
    await flush();
    expect(runOf(manager, "tour")?.index).toBe(1);
    expect(fake.press("ArrowLeft")).toBe(true);
    await flush();
    expect(runOf(manager, "tour")?.index).toBe(0);
    expect(fake.press("ArrowLeft")).toBe(false);
    expect(fake.press("Enter")).toBe(false);
    expect(fake.press("Escape")).toBe(true);
    await flush();
    expect(manager.getState().records.tour?.status).toBe("dismissed");
  });

  it("ignores the keys while the run is ending", async () => {
    const fake = createFakeDriver();
    const [a] = mountedSteps(fake, "a");
    let finishCleanup: (() => void) | undefined;
    const afterLeave = () =>
      new Promise<void>((resolve) => {
        finishCleanup = resolve;
      });
    const { manager } = await setup({
      guides: [defineGuide({ id: "tour", steps: [{ step: a, afterLeave }] })],
      fake,
    });
    manager.start("tour");
    await flush();
    manager.end("tour", "completed");
    await flush();
    expect(fake.keysBound).toBe(true);
    expect(fake.press("Escape")).toBe(false);
    finishCleanup?.();
    await flush();
    expect(manager.getState().records.tour?.status).toBe("completed");
  });

  it("never binds with `keyboard: false`", async () => {
    const { fake, manager } = await keyboardSetup(false);
    manager.start("tour");
    await flush();
    expect(fake.keysBound).toBe(false);
  });
});
