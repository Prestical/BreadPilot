import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { DEMOS, exampleAsProject } from "./demos";
import { exportUrl } from "./projects/api";
import { partsNeeded } from "./projects/parts";
import { PowerToggle } from "./projects/PowerToggle";
import { emptyResolved } from "./projects/view";
import { buildScene } from "./scene/model";
import { activeBuild, rememberedProject, useApp } from "./store";
import { LessonPanel } from "./tutorial/LessonPanel";
import { tutorialScene } from "./tutorial/scene";
import { learnViewFor } from "./tutorial/player";
import { COURSES } from "./lessons/course";
import { ModeSwitch } from "./ui/ModeSwitch";
import { PerfOverlay } from "./ui/PerfOverlay";
import { useShowPerf } from "./perf/perfSetting";
import { CodeSide } from "./ui/CodeSide";
import { ReportCard } from "./ui/ReportCard";
import { PromptBar } from "./ui/PromptBar";
import { SettingsDialog } from "./ui/Settings";
import { SetupDialog } from "./ui/Setup";
import { Tour } from "./ui/Tour";
import { Sidebar } from "./ui/Sidebar";
import { StageOverlay } from "./ui/StageOverlay";
import { StepCard, StepStrip } from "./ui/StepCard";
import { VersionMenu } from "./ui/VersionMenu";
import { PartsDialog } from "./ui/PartsDialog";
import { LessonTree } from "./ui/LessonTree";
import { Icon } from "./ui/Icon";

// three.js is big: load the 3D view separately so the page shell paints first.
const Workbench = lazy(() => import("./scene/Workbench"));

/** Below this width the step pop-up docks above the prompt instead of floating in 3D. */
const NARROW = "(max-width: 900px)";

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== "undefined" && matchMedia(NARROW).matches);
  useEffect(() => {
    const mq = matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export function App() {
  const mode = useApp((s) => s.mode);
  const learnView = useApp((s) => s.learnView);
  const setLearnView = useApp((s) => s.setLearnView);
  const setLessonsOpen = useApp((s) => s.setLessonsOpen);
  const showLabels = useApp((s) => s.showLabels);
  const toggleLabels = useApp((s) => s.toggleLabels);
  const resetCamera = useApp((s) => s.resetCamera);
  const resetSignal = useApp((s) => s.resetSignal);
  const hover = useApp((s) => s.hover);
  const setHover = useApp((s) => s.setHover);
  const source = useApp((s) => s.source);
  const agent = useApp((s) => s.agent);
  const power = useApp((s) => s.power);
  const stepIndex = useApp((s) => s.stepIndex);
  const setStep = useApp((s) => s.setStep);
  const tut = useApp((s) => s.tut);
  const tutTarget = useApp((s) => s.tutTarget);
  const tutExplain = useApp((s) => s.tutExplain);
  const codeOpen = useApp((s) => s.codeOpen);
  const setCodeOpen = useApp((s) => s.setCodeOpen);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const setSidebarOpen = useApp((s) => s.setSidebarOpen);
  const narrow = useNarrow();
  const showPerf = useShowPerf();
  const popupRef = useRef<HTMLDivElement>(null);
  const lessonRef = useRef<HTMLDivElement>(null);
  // The lesson's real text, invisible and at the whiteboard's size: painted onto the 3D board and
  // laid over it to take clicks while the camera rests there (Workbench).
  const [boardEl, setBoardEl] = useState<HTMLDivElement | null>(null);
  // The whiteboard's text docks beside the view while the board is off screen or too small to read.
  const [boardDocked, setBoardDocked] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const allSteps = useApp((s) => s.allSteps);
  const viewVersion = useApp((s) => s.viewVersion);
  // The build table always shows the open project or example (M20 20.1: a remembered project loads
  // there while the app opens in Learn); the build tools only show in Build.
  // Recomputed only when what it shows changes (20.2c): before, every render of the app (a hover,
  // a mode switch) rebuilt it, and with it every part's shapes on the build table.
  const agentProject = agent.project;
  const view = useMemo(() => activeBuild({ source, agent: { project: agentProject } as typeof agent, power, allSteps, viewVersion }), [source, agentProject, power, allSteps, viewVersion]);
  const project = source.kind === "agent" && agent.project?.id === source.id ? agent.project : null;
  // An example has its code too (25/11/2026): the Code view, Try it and Build for Pico work for it.
  const example = mode === "build" && source.kind === "demo" ? exampleAsProject(source.id, power) : null;
  const codeProject = project ?? example;
  // An older version (M9) is only looked at: its code isn't opened in the Code panel.
  const hasCode = mode === "build" && !!codeProject?.build?.code && !agent.busy && viewVersion === null;
  const showCode = hasCode && codeOpen;

  const buildTable = useMemo(() => {
    if (!view) return { model: buildScene(emptyResolved(), [], [], 0, showLabels), resolved: emptyResolved() };
    return { model: buildScene(view.resolved, view.build.wires, view.steps, stepIndex, showLabels, view.removed), resolved: view.resolved };
  }, [showLabels, view, stepIndex]);
  const learnTable = useMemo(() => tutorialScene(tut, showLabels), [tut, showLabels]);

  // In Learn the camera follows the lesson: reading and questions at the whiteboard, hands-on pages
  // at the table (player.ts learnViewFor). The user can still switch views with the buttons.
  const learnPage = tut.intro ? undefined : COURSES[tut.course]!.lessons[tut.lesson]!.lesson.pages[tut.page];
  useEffect(() => {
    setLearnView(learnViewFor(learnPage, tut.step, tut.intro, tut.finished));
  }, [learnPage, tut.step, tut.intro, tut.finished, setLearnView]);

  // Reopen the last project after a reload, and load the project list and the model options.
  useEffect(() => {
    const { openProject, refreshList, loadAiOptions, checkSetup } = useApp.getState();
    void refreshList();
    void loadAiOptions();
    void checkSetup();
    const last = rememberedProject();
    if (last) void openProject(last);
  }, []);

  // ← / → step through the build. → on the last step opens the code (user, 11/11/2026: no reach for
  // the mouse at the end); ← while the code is open goes back to the last step.
  const lastStep = (view?.steps.length ?? 1) - 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (mode !== "build" || t instanceof HTMLSelectElement || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      if (codeOpen) {
        if (e.key === "ArrowLeft") setCodeOpen(false);
        return;
      }
      if (e.key === "ArrowRight") {
        if (stepIndex >= lastStep && hasCode) setCodeOpen(true);
        else setStep(stepIndex + 1);
      }
      if (e.key === "ArrowLeft") setStep(stepIndex - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, codeOpen, stepIndex, setStep, lastStep, hasCode, setCodeOpen]);

  // While a run is in progress or a plan waits, the overlay card has the stage, not the step.
  const showSteps = mode === "build" && !!view && !agent.busy && project?.state !== "AWAIT_APPROVAL";
  const need = useMemo(() => (view ? partsNeeded(view.build) : undefined), [view]);
  // After a change, "what you need" would list the whole board: the change steps say what to add.
  const stepCard = showSteps && view ? <StepCard steps={view.steps} docked={narrow} need={view.change?.showing === "changes" ? undefined : need} hasCode={hasCode} change={view.change} /> : null;
  // What's open, so the 3D view isn't anonymous: the project's title and goal, or the example's.
  const demo = source.kind === "demo" ? DEMOS.find((d) => d.id === source.id) : undefined;
  const head = mode !== "build" ? null : project ? { title: project.title, goal: project.plans.at(-1)?.goal } : demo ? { title: demo.title, goal: demo.description } : null;

  return (
    <div className="shell" data-mode={mode}>
      <a className="skip-link" href="#stage">
        Skip to the build
      </a>
      <Sidebar />
      <SettingsDialog />
      <PartsDialog />
      <LessonTree />
      <SetupDialog />
      <Tour />
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} aria-hidden="true" />}

      <main className="stage" id="stage" data-tour="stage" tabIndex={-1} aria-label={mode === "learn" ? "3D room: learning table and whiteboard" : "3D workbench"}>
        {!sceneReady && (
          <div className="loading scene-loading" role="status">
            Loading the 3D workbench…
          </div>
        )}
        <Suspense fallback={null}>
          <Workbench
            mode={mode}
            learnView={learnView}
            build={buildTable}
            learn={learnTable}
            resetSignal={resetSignal}
            onHover={setHover}
            onTarget={(t) => {
              if (mode === "learn") tutTarget(t);
            }}
            onLearnPart={(ref) => tutExplain({ kind: "part", ref })}
            onLearnWire={(index) => tutExplain({ kind: "wire", index })}
            popupTarget={!narrow && stepCard ? popupRef : undefined}
            whiteboardEl={boardEl}
            onWhiteboardDock={setBoardDocked}
            lessonPopupTarget={!narrow && mode === "learn" && boardDocked ? lessonRef : undefined}
            onReady={() => setSceneReady(true)}
          />
        </Suspense>

        {/* Moved every frame to the current step's spot beside the board (PinToScreen). */}
        {!narrow && stepCard && (
          <div ref={popupRef} className="step-anchor">
            {stepCard}
          </div>
        )}

        <div className="stage-top">
          <div className="view-tools">
            <button type="button" className="icon-btn menu-btn" aria-label="Show projects" onClick={() => setSidebarOpen(true)}>
              <Icon name="menu" />
            </button>
            {mode === "build" && <PowerToggle />}
            {mode === "learn" && (
              <div className="power-toggle" role="group" aria-label="Look at">
                <button type="button" aria-pressed={learnView === "board"} onClick={() => setLearnView("board")}>
                  <Icon name="book" /> Whiteboard
                </button>
                <button type="button" aria-pressed={learnView === "table"} onClick={() => setLearnView("table")}>
                  <Icon name="chip" /> Table
                </button>
              </div>
            )}
            {mode === "learn" && (
              <button type="button" onClick={() => setLessonsOpen(true)}>
                <Icon name="menu" /> Lessons
              </button>
            )}
            <button type="button" data-tour="view" onClick={toggleLabels} aria-pressed={showLabels}>
              <Icon name="tag" /> {showLabels ? "Hide pin labels" : "Show pin labels"}
            </button>
            <button type="button" onClick={resetCamera}>
              <Icon name="reset" /> Reset view
            </button>
          </div>
          {head && (
            <div className="project-head">
              <h1>{head.title}</h1>
              {project && <VersionMenu p={project} />}
              {head.goal && <p>{head.goal}</p>}
            </div>
          )}
          <ModeSwitch />
          <div className="view-tools right">
            {/* M11: the whole project (every version) as a file, to keep or to open on another computer. */}
            {mode === "build" && project && !agent.busy && !codeOpen && (
              <a className="tool-btn" href={exportUrl(project.id)} download title="Save this project as a file you can open again in BreadPilot">
                <Icon name="export" /> Export
              </a>
            )}
            {hasCode && !codeOpen && (
              <button type="button" className="code-btn" onClick={() => setCodeOpen(true)}>
                <Icon name="code" /> Code
              </button>
            )}
          </div>
        </div>

        {/* Kept mounted and hidden in Learn (20.2c): building it on every switch cost a frame mid-move. */}
        {(
          <div className={`stage-bottom${mode === "build" ? "" : " is-hidden"}`} inert={mode !== "build"}>
            <StageOverlay />
            {narrow && stepCard}
            {showSteps && <StepStrip steps={view.steps} />}
            {/* After Build for Pico, a project with untested parts asks how it went on the real board. */}
            {codeProject && codeProject.state === "READY" && !agent.busy && <ReportCard project={codeProject} />}
            <PromptBar />
            <p className="view-help small">Drag to rotate · scroll to zoom · right-drag to pan · hover a hole for its connections</p>
          </div>
        )}

        {/* M20 20.1: the lesson's text, laid over the whiteboard (PinWhiteboard), or docked beside the
            view while the camera is at the table. */}
        {/* Always mounted (20.2c): remounting it on the way back to Learn re-painted and re-uploaded
            the whole board picture in the middle of the move. Inert unless the camera rests on the board. */}
        {(
          <div ref={setBoardEl} className="whiteboard-panel pinned board-twin" aria-label="Whiteboard" inert>
            <LessonPanel />
          </div>
        )}
        {/* At rest with the whiteboard out of view (the table): the current step as one card beside
            the board, like the builder's step pop-up (user, 28/11/2026); docked at the bottom on
            narrow windows. The chapter list stays on the whiteboard. */}
        {mode === "learn" && boardDocked && !narrow && (
          <div ref={lessonRef} className="step-anchor">
            <LessonPanel compact />
          </div>
        )}
        {mode === "learn" && boardDocked && narrow && (
          <div className="stage-bottom lesson-bottom">
            <LessonPanel compact />
          </div>
        )}

        {/* Slides over the whole stage from the right; stays mounted so it can slide back out. */}
        {hasCode && codeProject && <CodeSide p={codeProject} open={showCode} />}

        {showPerf && <PerfOverlay />}

        {hover && (
          <div className="tooltip" style={{ left: hover.x + 14, top: hover.y + 14 }} role="tooltip">
            {hover.lines.map((l, i) => (
              <div key={i} className={i === 0 ? "tt-title" : ""}>
                {l}
              </div>
            ))}
          </div>
        )}
      </main>

    </div>
  );
}
