import { callAsync } from "./async.js";
import { currentStepId, type RunInternal } from "./run.js";
import type {
  EndReason,
  Guide,
  GuideEvent,
  GuideRecord,
  GuideStorage,
} from "./types.js";

/** A record of an older version of the guide counts as no record. */
const effectiveRecord = (
  guide: Guide,
  record: GuideRecord | null
): GuideRecord | null =>
  record && record.version >= guide.version ? record : null;

interface RecordStoreOptions {
  emit: (event: GuideEvent) => void;
  guides: readonly Guide[];
  /** The records or `hydrated` changed. */
  onChange: () => void;
  storage: GuideStorage;
}

/**
 * Records of the guides (§11): hydration, optimistic writes with rollback,
 * and what each end reason writes.
 *
 * @internal
 */
export const createRecordStore = ({
  emit,
  guides,
  onChange,
  storage,
}: RecordStoreOptions) => {
  let destroyed = false;
  let hydrated = false;
  let records: Record<string, GuideRecord | null> = Object.fromEntries(
    guides.map((guide) => [guide.id, null])
  );
  /** Local write counter, and the count of each guide's latest write. */
  let writeCount = 0;
  const writtenAt = new Map<string, number>();
  /** Latest hydration: an older one finishing late is discarded. */
  let hydrations = 0;
  let markHydrated!: () => void;
  const whenHydrated = new Promise<void>((resolve) => {
    markHydrated = resolve;
  });

  const write = (guide: Guide, record: GuideRecord | null) => {
    const previous = records[guide.id] ?? null;
    writeCount += 1;
    writtenAt.set(guide.id, writeCount);
    records = { ...records, [guide.id]: record };
    onChange();
    callAsync(() =>
      record ? storage.set(guide.id, record) : storage.remove(guide.id)
    ).catch((error: unknown) => {
      if (records[guide.id] === record) {
        records = { ...records, [guide.id]: previous };
        onChange();
      }
      emit({
        type: "error",
        guideId: guide.id,
        stepId: record?.stepId ?? null,
        phase: "storage",
        error,
      });
    });
  };

  const readRecord = async (
    guide: Guide
  ): Promise<[string, GuideRecord | null]> => {
    try {
      return [guide.id, effectiveRecord(guide, await storage.get(guide.id))];
    } catch (error) {
      emit({
        type: "error",
        guideId: guide.id,
        stepId: null,
        phase: "storage",
        error,
      });
      return [guide.id, records[guide.id] ?? null];
    }
  };

  const hydrate = async () => {
    hydrations += 1;
    const hydration = hydrations;
    const startedAt = writeCount;
    const loaded = await Promise.all(guides.map(readRecord));
    if (destroyed || hydration !== hydrations) {
      return;
    }
    const next = { ...records };
    for (const [guideId, record] of loaded) {
      // A local write made after this read started is newer: keep it.
      if ((writtenAt.get(guideId) ?? 0) <= startedAt) {
        next[guideId] = record;
      }
    }
    records = next;
    hydrated = true;
    onChange();
    markHydrated();
  };

  const withStepId = (
    record: Omit<GuideRecord, "stepId">,
    stepId: string | null | undefined
  ): GuideRecord => (stepId ? { ...record, stepId } : record);

  const writeEnd = (
    run: RunInternal,
    reason: EndReason,
    errorPhase: string
  ) => {
    const { guide } = run;
    const base = { version: guide.version, updatedAt: Date.now() };
    const stepId = currentStepId(run);
    if (reason === "completed") {
      write(guide, { ...base, status: "completed" });
    } else if (reason === "dismissed") {
      write(guide, withStepId({ ...base, status: "dismissed" }, stepId));
    } else if (reason === "missing" || reason === "error") {
      const previous = records[guide.id];
      if (stepId === null && previous && previous.status !== "in-progress") {
        // Nothing was shown in this run: a completed or dismissed record
        // stays as it is (no downgrade to in-progress without a step).
        return;
      }
      const lastStepId =
        stepId ??
        (previous?.status === "in-progress" ? previous.stepId : undefined);
      write(
        guide,
        withStepId(
          {
            ...base,
            status: "in-progress",
            lastError: { phase: errorPhase, at: base.updatedAt },
          },
          lastStepId
        )
      );
    }
  };

  return {
    get all() {
      return records;
    },
    get hydrated() {
      return hydrated;
    },
    whenHydrated,
    write,
    writeEnd,
    /** Reads the storage, now and on each of its notifications. */
    connect: () => {
      const unsubscribe = storage.subscribe?.(() => {
        hydrate();
      });
      hydrate();
      return () => {
        destroyed = true;
        unsubscribe?.();
      };
    },
  };
};

export type RecordStore = ReturnType<typeof createRecordStore>;
