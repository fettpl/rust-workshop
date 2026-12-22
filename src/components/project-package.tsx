"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileCode, Eye } from "lucide-react";
import type { ProjectPackage as Package } from "@/domain/types";
import {
  hasDatedPackageExposure,
  packageDownloadPath,
  packageRevealRefs,
  type PackageVariant,
} from "@/domain/project-package";
import { revealCourseProjectPackageVariant } from "@/content/learning-context";
import { lessons } from "@/content/course";
import { useLearning } from "./learning-provider";
import { Eyebrow } from "./ui";
import { localizedPackageMarkdown } from "@/i18n/package-markdown";
import { useLocale } from "./locale-provider";
import { stepKey } from "@/persistence/state";

export function ProjectPackage({ project }: { project: Package }) {
  const { t, locale, courseText } = useLocale();
  const { state, update } = useLearning();
  const [variant, setVariant] = useState<PackageVariant>("starter");
  const [accessThrough, setAccessThrough] = useState(() => Date.now());
  const starterRefs = project.starterRevealStepRefs ?? [];
  const starterAccessGranted =
    starterRefs.length > 0 &&
    starterRefs.every((ref) =>
      hasDatedPackageExposure(state, ref, accessThrough),
    );
  const starterAccessRequired = starterRefs.length > 0 && !starterAccessGranted;
  const starterTasks = starterRefs.flatMap((ref) => {
    const lesson = lessons.find((candidate) => candidate.id === ref.lessonId);
    const step = lesson?.steps.find((candidate) => candidate.id === ref.stepId);
    return lesson && step ? [{ lesson, step }] : [];
  });
  const practiceTask =
    starterTasks.find(({ lesson, step }) => {
      const progress = state.steps[stepKey(lesson.id, step.id)];
      return !progress?.completed && !progress?.revealed;
    }) ??
    starterTasks.find(
      ({ lesson, step }) => !state.steps[stepKey(lesson.id, step.id)]?.revealed,
    ) ??
    starterTasks[0];
  const previewRefs = useMemo(
    () => packageRevealRefs(project, variant),
    [project, variant],
  );
  const needsExposure = previewRefs.some(
    (ref) => !hasDatedPackageExposure(state, ref, Infinity),
  );
  useEffect(() => {
    if (starterAccessRequired) return;
    const now = Date.now();
    if (previewRefs.some((ref) => !hasDatedPackageExposure(state, ref, now))) {
      update((current) =>
        revealCourseProjectPackageVariant(
          current,
          project,
          lessons,
          variant,
          now,
        ),
      );
    }
  }, [previewRefs, project, starterAccessRequired, state, update, variant]);
  useEffect(() => {
    if (
      process.env.NODE_ENV !== "production" ||
      !("serviceWorker" in navigator)
    )
      return;
    let active = true;
    void navigator.serviceWorker.ready.then((registration) => {
      if (!active) return;
      registration.active?.postMessage({
        type: "CACHE_RESOURCES",
        urls: (["pl", "en"] as const).flatMap((locale) =>
          (["starter", "solution"] as const).map(
            (variant) =>
              new URL(
                packageDownloadPath(project, variant, locale),
                window.location.origin,
              ).href,
          ),
        ),
      });
    });
    return () => {
      active = false;
    };
  }, [project]);
  const [path, setPath] = useState(
    project.files.find((file) => file.path === "README.md")?.path ??
      project.files[0].path,
  );
  const file =
    project.files.find((item) => item.path === path) ?? project.files[0];
  const content =
    variant === "solution" ? (file.solution ?? file.starter) : file.starter;
  function expose(nextVariant: PackageVariant, at = Date.now()) {
    update((state) =>
      revealCourseProjectPackageVariant(
        state,
        project,
        lessons,
        nextVariant,
        at,
      ),
    );
  }
  function showVariant(nextVariant: PackageVariant, at = Date.now()) {
    if (nextVariant === "starter") setAccessThrough(at);
    expose(nextVariant, at);
    setVariant(nextVariant);
  }
  function tryIndependently() {
    if (!practiceTask) return;
    update((current) => ({
      ...current,
      resume: {
        ...current.resume,
        view: "lesson",
        lessonId: practiceTask.lesson.id,
        stepIndex: practiceTask.lesson.steps.indexOf(practiceTask.step),
        panel: "lesson",
      },
    }));
  }
  return (
    <section className="project-package" aria-label={t("Pakiet Cargo")}>
      <Eyebrow>{t("OD EDYTORA DO TERMINALA")}</Eyebrow>
      <h2>{courseText(project.title)}</h2>
      <p>{courseText(project.description)}</p>
      <ol>
        {project.instructions.map((instruction) => (
          <li key={courseText(instruction)}>{courseText(instruction)}</li>
        ))}
      </ol>
      <p className="muted">
        {t(
          "Pakiet zawiera pliki ćwiczenia. Swoje rozwiązania z edytora możesz przenieść do nich po rozpakowaniu. Pobranie plików ani uruchomienie Cargo poza aplikacją nie zalicza automatycznie lekcji.",
        )}
      </p>
      {starterAccessRequired ? (
        <section
          className="package-access-warning"
          aria-label={t("Ostrzeżenie przed starterem")}
        >
          <h3>{t("Starter zawiera rozwiązania tych zadań")}</h3>
          <p>
            {t(
              "Podgląd lub pobranie startera zapisze pomoc w wymienionych zadaniach. Spróbuj najpierw samodzielnie albo świadomie otwórz starter z pomocą.",
            )}
          </p>
          <ul>
            {starterTasks.map(({ lesson, step }) => (
              <li key={`${lesson.id}:${step.id}`}>
                <strong>{courseText(lesson.title)}</strong>:{" "}
                {courseText(step.title)}
              </li>
            ))}
          </ul>
          <div className="package-access-actions">
            <button className="secondary" onClick={tryIndependently}>
              {t("Spróbuj najpierw samodzielnie")}
            </button>
            <button
              className="primary"
              onClick={() => showVariant("starter")}
            >
              {t("Otwórz starter z pomocą")}
            </button>
          </div>
        </section>
      ) : needsExposure ? (
        <p aria-live="polite">{t("Otwieranie pakietu…")}</p>
      ) : (
        <>
          <div className="package-variants" aria-label={t("Wariant pakietu")}>
            <button
              className="secondary"
              aria-pressed={variant === "starter"}
              onClick={() => showVariant("starter")}
            >
              {t("Pliki startowe")}
            </button>
            <button
              className="secondary"
              aria-pressed={variant === "solution"}
              onClick={() => showVariant("solution")}
            >
              <Eye size={17} />
              {t("Pokaż rozwiązanie pakietu")}
            </button>
          </div>
          <p className="package-help-note">
            {project.starterRevealStepRefs?.length
              ? t(
                  "Podgląd lub pobranie plików startowych zapisuje pomoc w zadaniach, których rozwiązania zawiera starter. Rozwiązanie pakietu zapisuje także pomoc w powiązanych zadaniach Rust.",
                )
              : t(
                  "Podgląd rozwiązania zapisuje użycie pomocy w powiązanych lekcjach.",
                )}{" "}
            {t("Wcześniejsze samodzielne wyniki pozostają zachowane.")}
          </p>
          <div className="package-file-header">
            <label>
              {t("Plik w pakiecie")}
              <select
                aria-label={t("Plik w pakiecie")}
                value={file.path}
                onChange={(event) => setPath(event.target.value)}
              >
                {project.files.map((item) => (
                  <option key={item.path} value={item.path}>
                    {item.path}
                  </option>
                ))}
              </select>
            </label>
            <a
              className="primary"
              href={packageDownloadPath(project, variant, locale)}
              download={`${project.id}-${variant}.zip`}
              onClick={() => expose(variant)}
            >
              <Download size={17} />
              {variant === "starter"
                ? t("Pobierz pakiet startowy")
                : t("Pobierz rozwiązanie")}
            </a>
          </div>
          <div className="package-file-caption">
            <FileCode size={16} />
            <strong>{file.path}</strong>
            <span>
              {variant === "starter"
                ? t("Plik startowy")
                : t("Rozwiązanie referencyjne")}
            </span>
          </div>
          <pre
            className="package-file-content"
            tabIndex={0}
            aria-label={t("Zawartość pliku")}
          >
            <code>
              {file.path.endsWith(".md")
                ? localizedPackageMarkdown(content, locale)
                : content}
            </code>
          </pre>
        </>
      )}
    </section>
  );
}
