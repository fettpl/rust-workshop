import { expect, test, type Page } from "@playwright/test";
import { lessons, projects } from "./polish-course.helper";
import type { UserState } from "../../src/domain/types";
import { createInitialState } from "../../src/persistence/state";

const project = projects.find((item) => item.id === "todo-command-session")!;
const packageDefinition = project.package!;
const affected = packageDefinition.starterRevealStepRefs!.map((ref) => {
  const lesson = lessons.find((item) => item.id === ref.lessonId)!;
  return lesson.steps.find((item) => item.id === ref.stepId)!;
});

async function seedState(page: Page, state: UserState) {
  await page.goto("/");
  await page.evaluate(async (next) => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("rust-workshop-state", 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("user-state"))
          request.result.createObjectStore("user-state");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("user-state", "readwrite");
        transaction.objectStore("user-state").put(next, "current");
        transaction.oncomplete = () => {
          database.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
    });
  }, state);
  await page.reload();
}

async function savedState(page: Page): Promise<UserState> {
  await expect(page.locator(".save-status")).toHaveText(
    "Zapisano na tym urządzeniu",
  );
  return page.evaluate(
    () =>
      new Promise<UserState>((resolve, reject) => {
        const request = indexedDB.open("rust-workshop-state");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const read = database
            .transaction("user-state", "readonly")
            .objectStore("user-state")
            .get("current");
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            database.close();
            resolve(read.result as UserState);
          };
        };
      }),
  );
}

async function openProject(page: Page) {
  await page.getByRole("button", { name: "Projekt", exact: true }).click();
  await page
    .getByRole("navigation", { name: "Wybierz projekt" })
    .getByRole("button", { name: project.title })
    .click();
  return page.getByRole("region", { name: "Pakiet Cargo" });
}

test("project brief stays neutral until a starter preview is explicitly opened", async ({
  page,
}) => {
  const initial = createInitialState();
  initial.onboarding = { completed: true, name: "Ada", minutes: 15 };
  initial.diagnostic = {
    completed: true,
    answers: {},
    score: 0,
    recommendation: "",
  };
  initial.settings.accessibleEditor = true;
  initial.resume = { ...initial.resume, view: "project" };
  await seedState(page, initial);

  const panel = await openProject(page);
  const warning = panel.getByRole("region", {
    name: "Ostrzeżenie przed starterem",
  });
  await expect(warning).toBeVisible();
  await expect(panel.getByLabel("Zawartość pliku")).toHaveCount(0);
  for (const step of affected)
    await expect(warning).toContainText(step.title);
  const beforePractice = await savedState(page);
  expect(beforePractice.events).toEqual(initial.events);
  expect(
    packageDefinition.starterRevealStepRefs!.every(
      (ref) =>
        !beforePractice.steps[`${ref.lessonId}:${ref.stepId}`]?.revealed,
    ),
  ).toBe(true);

  await warning
    .getByRole("button", { name: "Spróbuj najpierw samodzielnie", exact: true })
    .click();
  await expect(page.locator(".task-pane h1")).toHaveText(affected[0].title);
  const afterPractice = await savedState(page);
  expect(
    afterPractice.events.filter((event) =>
      event.id.startsWith("supplied-solution:"),
    ),
  ).toHaveLength(0);
  for (const ref of packageDefinition.starterRevealStepRefs!)
    expect(
      afterPractice.steps[`${ref.lessonId}:${ref.stepId}`]?.revealed ?? false,
    ).toBe(false);

  const panelAfterPractice = await openProject(page);
  await panelAfterPractice
    .getByRole("button", { name: "Otwórz starter z pomocą", exact: true })
    .click();
  await expect(panelAfterPractice.getByLabel("Zawartość pliku")).toBeVisible();
  const afterConsent = await savedState(page);
  for (const ref of packageDefinition.starterRevealStepRefs!) {
    expect(afterConsent.steps[`${ref.lessonId}:${ref.stepId}`]?.revealed).toBe(
      true,
    );
  }
  expect(
    afterConsent.events.filter((event) =>
      event.id.startsWith("supplied-solution:"),
    ),
  ).toHaveLength(packageDefinition.starterRevealStepRefs!.length);
});
