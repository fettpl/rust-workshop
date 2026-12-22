import { describe, expect, it } from "vitest";
import {
  createInitialState,
  createStepProgress,
  prepareBackup,
  exportState,
  importState,
  migrateState,
  MAX_IMPORT_BYTES,
  stepKey,
} from "./state";

describe("state persistence", () => {
  it("creates the exact dashboard resume defaults and stable step keys", () => {
    const state = createInitialState();
    expect(state.schemaVersion).toBe(3);
    expect(state.onboarding).not.toHaveProperty("background");
    expect(state.resume).toMatchObject({
      view: "dashboard",
      lessonId: "first-program",
      stepIndex: 0,
      panel: "lesson",
    });
    expect(state.routePreference).toBe("core");
    expect(createStepProgress("fn main() {}").code).toBe("fn main() {}");
    expect(stepKey("memory", "move")).toBe("memory:move");
  });

  it("accepts a missing or unknown optional route preference without moving resume state", () => {
    const state = createInitialState();
    state.resume = {
      view: "lesson",
      lessonId: "weak-links",
      stepIndex: 4,
      panel: "code",
      focus: true,
    };
    state.steps[stepKey("weak-links", "weak-link-gate")] = {
      ...createStepProgress("fn main() { /* saved advanced draft */ }"),
      answer: "saved advanced answer",
    };
    const exported = JSON.parse(exportState(state)) as {
      state: Record<string, unknown>;
    };
    delete exported.state.routePreference;
    const missing = importState(
      JSON.stringify({
        ...exported,
        state: { ...exported.state },
      }),
    );
    expect(missing.routePreference).toBe("core");
    expect(missing.resume).toEqual(state.resume);

    exported.state.routePreference = "future-view";
    const unknown = importState(JSON.stringify(exported));
    expect(unknown.routePreference).toBe("future-view");
    expect(unknown.resume).toEqual(state.resume);
  });

  it("migrates v2 state while preserving progress and removing the legacy onboarding background", () => {
    const migrated = migrateState({
      schemaVersion: 2,
      appVersion: "0.1.0",
      updatedAt: 20,
      onboarding: {
        completed: true,
        name: "Ada",
        background: "python",
        minutes: 20,
      },
      diagnostic: {
        completed: true,
        answers: { q1: "a" },
        score: 1,
        recommendation: "memory",
      },
      resume: {
        view: "review",
        lessonId: "memory",
        stepIndex: 2,
        panel: "output",
        focus: true,
      },
      steps: {
        "memory:move": {
          code: 'let x = String::from("draft");',
          answer: "move",
          hints: 2,
          revealed: true,
          completed: true,
          attempts: [
            {
              at: 11,
              code: "draft",
              passed: true,
              feedback: "good",
            },
          ],
          rubricChecks: ["ownership"],
          traceIndex: 1,
        },
      },
      events: [
        {
          id: "event-1",
          conceptIds: ["ownership"],
          lessonId: "memory",
          stepId: "move",
          kind: "fix",
          passed: true,
          hints: 1,
          revealed: true,
          at: 12,
          delayed: true,
          gate: true,
          evaluator: "compilation",
        },
      ],
      mastery: {
        ownership: { level: "practiced", reason: "fix", updatedAt: 13 },
      },
      review: [
        {
          conceptId: "ownership",
          dueAt: 100,
          intervalDays: 2,
          attempts: 1,
          reason: "fix",
          lastReviewedAt: 14,
        },
      ],
      reviewSession: {
        conceptId: "ownership",
        mode: "challenge",
        sessionId: "session-1",
        startedAt: 15,
        wasDue: true,
      },
      notes: { memory: "keep me" },
      bookmarks: ["memory:move"],
      ratings: [{ conceptId: "ownership", rating: "good", at: 16 }],
      settings: { theme: "dark", editorFontSize: 18, accessibleEditor: true },
    });

    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.onboarding).toEqual({
      completed: true,
      name: "Ada",
      minutes: 20,
    });
    expect(migrated.steps["memory:move"]).toMatchObject({
      code: 'let x = String::from("draft");',
      hints: 2,
      completed: true,
    });
    expect(migrated.events[0]).toMatchObject({ id: "event-1", gate: true });
    expect(migrated.reviewSession?.sessionId).toBe("session-1");
    expect(migrated.notes).toEqual({ memory: "keep me" });
    expect(migrated.settings).toEqual({
      theme: "dark",
      editorFontSize: 18,
      accessibleEditor: true,
    });
  });

  it("preserves the optional v2 route preference during migration", () => {
    const state = createInitialState();
    const migrated = migrateState({
      ...state,
      schemaVersion: 2,
      routePreference: "advanced-saved-route",
      onboarding: { ...state.onboarding, background: "python" },
    });
    expect(migrated.routePreference).toBe("advanced-saved-route");
  });

  it("migrates v1 state without losing drafts, notes or bookmarks", () => {
    const migrated = migrateState({
      schemaVersion: 1,
      appVersion: "0.0.1",
      updatedAt: 10,
      onboarding: {
        completed: true,
        name: "Ada",
        background: "python",
        minutes: 20,
      },
      diagnostic: {
        completed: true,
        answers: { q1: "a" },
        score: 1,
        recommendation: "memory",
      },
      resume: { view: "lesson", lessonId: "memory", stepIndex: 1 },
      steps: {
        "memory:move": {
          code: 'let x = String::from("draft");',
          answer: "move",
          hints: 1,
          revealed: false,
          completed: false,
          attempts: [],
          rubricChecks: [],
          traceIndex: 0,
        },
      },
      events: [],
      mastery: {},
      review: [],
      notes: { memory: "keep me" },
      bookmarks: ["memory:move"],
      settings: { theme: "dark", accessibleEditor: true },
    });
    expect(migrated.schemaVersion).toBe(3);
    expect(migrated.steps["memory:move"].code).toContain("draft");
    expect(migrated.notes).toEqual({ memory: "keep me" });
    expect(migrated.bookmarks).toEqual(["memory:move"]);
    expect(migrated.resume.panel).toBe("lesson");
    expect(migrated.onboarding).not.toHaveProperty("background");

    const exported = exportState(migrated);
    expect(exported).not.toContain("background");
    expect(importState(exported)).toEqual(migrated);
  });

  it("round trips a v3 export without legacy onboarding fields", () => {
    const state = createInitialState();
    const exported = exportState(state);
    expect(JSON.parse(exported)).toMatchObject({ schemaVersion: 3 });
    expect(exported).not.toContain("background");
    const imported = importState(exported);
    expect(imported).toEqual(state);
  });

  it("restores the previously rejected oversized legacy JSON without trimming history", () => {
    const state = createInitialState();
    const output = "x".repeat(125_000);
    state.steps["history:long"] = {
      ...createStepProgress("// keep this draft"),
      attempts: Array.from({ length: 160 }, (_, index) => ({
        at: index,
        passed: false,
        feedback: "keep this feedback",
        result: {
          status: "runtime-error" as const,
          stdout: output,
          stderr: "",
          diagnostics: [],
          durationMs: 1,
        },
      })),
    };
    const exported = exportState(state);
    expect(new TextEncoder().encode(exported).byteLength).toBeGreaterThan(
      20_000_000,
    );
    expect(importState(exported)).toEqual(state);
  });

  it("keeps large UTF-8 histories in a bounded plain JSON restore export", async () => {
    const state = createInitialState();
    state.notes.personal = "zażółć gęślą jaźń 🦀".repeat(400_000);
    const backup = prepareBackup(state);
    expect(backup.blob.size).toBeGreaterThan(5_000_000);
    expect(backup.blob.size).toBeLessThan(MAX_IMPORT_BYTES);
    expect(importState(await backup.blob.text())).toEqual(state);
  });

  it("measures Unicode imports in UTF-8 bytes at the bounded boundary", () => {
    const state = createInitialState();
    state.notes.personal = "é".repeat(1000);
    const exported = exportState(state);
    const bytes = new TextEncoder().encode(exported).byteLength;
    expect(bytes).toBeGreaterThan(exported.length);
    expect(importState(new TextEncoder().encode(exported))).toEqual(state);
    expect(() => importState(new Uint8Array(MAX_IMPORT_BYTES + 1))).toThrow(
      /zbyt duży/i,
    );
  });

  it.each([MAX_IMPORT_BYTES - 1, MAX_IMPORT_BYTES, MAX_IMPORT_BYTES + 1])(
    "checks restore eligibility at exactly %i UTF-8 bytes",
    async (targetBytes) => {
      const state = createInitialState();
      const emptyNote = exportState({ ...state, notes: { personal: "" } });
      state.notes.personal = "x".repeat(
        targetBytes - new TextEncoder().encode(emptyNote).byteLength,
      );
      const { blob, restorable } = prepareBackup(state);
      expect(blob.size).toBe(targetBytes);
      const raw = await blob.text();
      if (targetBytes > MAX_IMPORT_BYTES) {
        expect(restorable).toBe(false);
        expect(() => importState(raw)).toThrow(/zbyt duży/);
        expect(JSON.parse(raw).state).toEqual(state);
      } else {
        expect(restorable).toBe(true);
        expect(importState(raw)).toEqual(state);
      }
    },
    30_000,
  );

  it("round trips a pinned review exercise while preserving legacy sessions", () => {
    const pinned = {
      ...createInitialState(),
      reviewSession: {
        conceptId: "function-ownership",
        mode: "challenge" as const,
        sessionId: "delayed-session",
        startedAt: 10_000,
        wasDue: true,
        exerciseId: "review-function-ownership-delayed-v1",
      },
    };
    expect(importState(exportState(pinned)).reviewSession).toEqual(
      pinned.reviewSession,
    );
    const legacy = exportState({
      ...pinned,
      reviewSession: { ...pinned.reviewSession, exerciseId: undefined },
    });
    expect(importState(legacy).reviewSession?.exerciseId).toBeUndefined();
  });

  it("round trips TOML drafts and manifest attempts without a RunResult", () => {
    const state = createInitialState();
    const key = stepKey(
      "cargo-dependency-contract",
      "cargo-dependency-contract-gate",
    );
    state.steps[key] = {
      ...createStepProgress('[workspace]\nresolver = "3"\n'),
      attempts: [
        {
          at: 42,
          code: '[workspace]\nresolver = "3"\n',
          passed: false,
          feedback: "Uzupełnij zależność.",
        },
      ],
    };
    state.events.push({
      id: "manifest-attempt",
      conceptIds: ["cargo-dependency-contract"],
      lessonId: "cargo-dependency-contract",
      stepId: "cargo-dependency-contract-gate",
      kind: "assessment",
      passed: false,
      hints: 0,
      revealed: false,
      at: 42,
      evaluator: "manifest-contract",
    });
    expect(importState(exportState(state))).toEqual(state);
  });

  it("preserves an existing ownership resume when the new course starts with foundations", () => {
    const old = createInitialState();
    old.resume = {
      view: "lesson",
      lessonId: "memory-intro",
      stepIndex: 1,
      panel: "code",
      focus: true,
    };
    old.steps["memory-intro:memory-run"] = {
      ...createStepProgress('fn main() { println!("kept"); }'),
      hints: 1,
    };
    old.settings.editorFontSize = 14;
    expect(importState(exportState(old))).toEqual(old);
    expect(createInitialState().resume.lessonId).toBe("first-program");
  });

  it("rejects malformed or future imports", () => {
    const state = createInitialState();
    expect(() => importState('{"schemaVersion":99}')).toThrow(
      /nieobsług|schemat|wersj/i,
    );
    expect(() =>
      importState(
        JSON.stringify({
          schemaVersion: 3,
          appVersion: "x",
          exportedAt: 1,
          state: { ...state, future: true },
        }),
      ),
    ).toThrow();
    expect(() =>
      importState(
        JSON.stringify({
          schemaVersion: 3,
          appVersion: "x",
          exportedAt: 1,
          state: { ...state, notes: { __proto__: "polluted" } },
        }),
      ),
    ).toThrow();
    expect(() =>
      importState(
        JSON.stringify({
          schemaVersion: 3,
          appVersion: "x",
          exportedAt: "yesterday",
          state,
        }),
      ),
    ).toThrow(/date|data|ISO/i);
    expect(() =>
      importState(
        JSON.stringify({
          schemaVersion: 1,
          appVersion: "x",
          exportedAt: new Date().toISOString(),
          state: { ...state, schemaVersion: 3 },
        }),
      ),
    ).toThrow(/wersj/i);
  });
});

describe("additive event evidence version", () => {
  const versionedState = (version: unknown) => {
    const state = createInitialState();
    state.events = [
      {
        id: "versioned",
        conceptIds: [],
        lessonId: "old",
        stepId: "saved",
        kind: "assessment",
        passed: true,
        hints: 1,
        revealed: true,
        at: 42,
        gate: false,
        evaluator: "tests",
        evidenceVersion: version,
      } as never,
    ];
    return state;
  };
  it.each([2, 999])(
    "roundtrips positive version %i without resetting saved state",
    (version) => {
      const state = versionedState(version);
      state.steps["old:saved"] = {
        ...createStepProgress("old draft"),
        completed: true,
        hints: 1,
        revealed: true,
      };
      const restored = importState(exportState(state));
      expect(restored).toEqual(state);
      expect(restored.schemaVersion).toBe(3);
      expect(restored.events).toEqual(state.events);
    },
  );
  it("leaves legacy events unstamped and preserves raw array order", () => {
    const state = versionedState(2);
    const old = {
      ...state.events[0],
      id: "legacy",
      conceptIds: ["copy-semantics", "move-semantics"],
    };
    delete old.evidenceVersion;
    state.events.unshift(old);
    expect(importState(exportState(state)).events).toEqual(state.events);
  });
  it.each([0, -1, 1.5, "2"])(
    "rejects invalid evidence version %s",
    (version) => {
      const envelope = JSON.parse(exportState(createInitialState()));
      envelope.state = versionedState(version);
      expect(() => importState(JSON.stringify(envelope))).toThrow();
    },
  );
});
