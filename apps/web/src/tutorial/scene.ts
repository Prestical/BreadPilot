import { resolveBuild, type Build } from "@breadpilot/circuit-core";
import { buildScene, keyPos, resolvedWires, type SceneModel } from "../scene/model";
import { targetKey } from "../scene/targets";
import type { Vec3 } from "../scene/coords";
import { COURSES } from "../lessons/course";
import type { TutorialState } from "./playerState";
import { chapterBuild } from "./engine";
import { circuitOf, stepsOf, tourChapter } from "./player";
import { explain } from "./explain";
import { tableBuild } from "./playerState";

const HIGHLIGHTABLE = /^(\d{1,2}[a-j]|R[LR][+-]:\d{1,2}|pin:\d{1,2})$/;

/**
 * What the learning table shows for the current lesson page: a tour page as the tutorial did (its
 * parts, wires revealed at `showWires`, the learner's attempt); a build page step by step like the
 * builder; any other page with a circuit, the finished circuit; else the bare board and Pico.
 * Holes and pins in a page's `show` glow.
 */
export function tutorialScene(t: TutorialState, userLabels: boolean): { model: SceneModel; resolved: ReturnType<typeof resolveBuild>["resolved"] } {
  const lm = COURSES[t.course]!.lessons[t.lesson]!;
  const page = t.intro ? undefined : lm.lesson.pages[t.page];
  const show = (page?.show ?? []).filter((k) => HIGHLIGHTABLE.test(k));
  // 20.4e: what's being explained lights up (a part's holes, a pin, a code line's pin and parts).
  if (t.explain) {
    const code = page?.kind === "code" || page?.kind === "run" || page?.kind === "real" ? lm.lesson.code?.[page.code ?? ""] : undefined;
    show.push(...(explain(tableBuild(COURSES[t.course]!, t), t.explain, code ? { source: code.source } : undefined)?.highlights ?? []));
  }

  if (page?.kind === "tour") {
    const chapter = tourChapter(lm, page);
    const step = page.steps[t.step]!;
    const base = chapterBuild(chapter);
    const firstWireStep = page.steps.findIndex((s) => s.showWires);
    const showChapterWires = firstWireStep !== -1 && t.step >= firstWireStep;

    const build = t.attempt ? { ...base, wires: [...base.wires, t.attempt.wire] } : base;
    const { resolved } = resolveBuild(build);
    const attemptIndex = t.attempt ? build.wires.length - 1 : -1;

    const wires = resolved
      ? resolvedWires(resolved, build.wires, (i) => {
          if (i === attemptIndex) return t.attempt!.blocked ? "blocked" : "ok";
          if (!showChapterWires) return null;
          return t.step === firstWireStep ? "current" : "done";
        }).map((w) => (w.id === `w${attemptIndex}` ? { ...w, color: "white" } : { ...w, color: "black" }))
      : [];

    const highlights = [...(step.highlight ?? []), ...show];
    if (t.pending) highlights.push(targetKey(t.pending));
    const focus = (step.focus ?? []).map(keyPos).filter((p): p is Vec3 => !!p);

    return {
      model: { pico: "done", parts: (resolved?.parts ?? []).map((part) => ({ part, state: "done" as const })), wires, highlights, focus: focus.length ? focus : null, showLabels: userLabels || !!step.labels },
      resolved,
    };
  }

  const name = page ? circuitOf(lm, page) : undefined;
  const build: Build | undefined = name ? lm.builds[name] : undefined;
  const { resolved } = resolveBuild(build ?? chapterBuild({ id: "empty", title: "", summary: "", steps: [] }));
  if (!resolved) return { model: { pico: "done", parts: [], wires: [], highlights: show, focus: null, showLabels: userLabels }, resolved };
  const steps = build ? stepsOf(build) : [];
  // A build page walks through its steps; other pages show the finished circuit (every step done).
  const current = page?.kind === "build" ? t.step : steps.length;
  const model = buildScene(resolved, build?.wires ?? [], steps, current, userLabels);
  return { model: { ...model, highlights: [...model.highlights, ...show] }, resolved };
}
