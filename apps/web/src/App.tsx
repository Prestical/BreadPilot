import { lazy, Suspense, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { DEMOS, exampleAsProject } from "./demos";
import { exportUrl } from "./projects/api";
import { partsNeeded } from "./projects/parts";
import { PowerToggle } from "./projects/PowerToggle";
import { emptyResolved } from "./projects/view";
import { buildScene } from "./scene/model";
import { activeBuild, areaOf, rememberedProject, shownBoard, useApp } from "./store";
import { boardShort } from "./boards";
import { usePlayground, useTurnBench } from "./playground/playgroundStore";
import { playgroundBoard, withAnswer, withGhost } from "./playground/scene";
import { answerKey } from "./tutorial/player";
import { turnOf } from "./tutorial/playerState";
import { PlaygroundPanel } from "./playground/PlaygroundPanel";
import { PlaygroundCode } from "./playground/PlaygroundCode";
import { LessonPanel } from "./tutorial/LessonPanel";
import { tutorialScene } from "./tutorial/scene";
import { lessonKey } from "./tutorial/keys";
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
import { BoardDialog } from "./ui/BoardDialog";
import { useBoardChoice } from "./boardChoice";
import { LessonTree } from "./ui/LessonTree";
import { RunBar } from "./run/RunBar";
import { useRun } from "./run/runStore";
import { Icon } from "./ui/Icon";
import { SceneBoundary, SceneFallback } from "./ui/SceneFallback";

// three.js is big: load the 3D view separately so the page shell paints first.
const Workbench = lazy(() => import("./scene/Workbench"));

/**
 * Below this STAGE width the step and lesson cards dock under the 3D view instead of floating
 * beside the board (styles.css uses the same number in its `@container stage` rules). The stage's
 * own width, not the window's: the sidebar takes part of the window (user, 04/12/2026: narrow
 * windows broke the layout between 900 and 1100 px).
 */
const NARROW_STAGE = 820;

/**
 * Where the tool bar ends, as `--tools-bottom` on the stage: panels pinned under it (the
 * Playground's cards, a lesson's bench) start there, so a tool bar that wraps onto a second row on a
 * narrow stage never ends up under them.
 */
function useToolsBand(stage: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = stage.current;
    const top = el?.querySelector<HTMLElement>(".stage-top");
    if (!el || !top || typeof ResizeObserver === "undefined") return;
    const set = () => el.style.setProperty("--tools-bottom", `${Math.round(top.offsetTop + top.offsetHeight)}px`);
    const ro = new ResizeObserver(set);
    ro.observe(top);
    set();
    return () => ro.disconnect();
  }, [stage]);
}

function useNarrowStage(stage: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(() => typeof innerWidth === "number" && innerWidth - 296 <= NARROW_STAGE);
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setNarrow((e?.contentRect.width ?? el.clientWidth) <= NARROW_STAGE));
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);
  return narrow;
}

export function App() {
  const mode = useApp((s) => s.mode);
  // M22 (owner, 15/12/2026): the app opens in Build, so the board pop-up comes first there too: once the
  // first-run setup and the tour are out of the way, and not over a project that is opened again.
  const setupOpen = useApp((s) => s.setupOpen);
  const tourOpen = useApp((s) => s.tourOpen);
  const [started, setStarted] = useState(false);
  const startAsk = useRef(true);
  useEffect(() => {
    if (!started || setupOpen || tourOpen || !startAsk.current) return;
    startAsk.current = false;
    const s = useApp.getState();
    if (s.mode === "build" && s.source.kind === "agent" && !s.source.id) useBoardChoice.getState().openPicker();
  }, [started, setupOpen, tourOpen]);
  // M22: the first time the Playground opens, ask which microcontroller to build with.
  useEffect(() => {
    const b = useBoardChoice.getState();
    if (mode === "playground" && !b.asked && !b.pickerOpen) b.openPicker();
  }, [mode]);
  const learnView = useApp((s) => s.learnView);
  const setLearnView = useApp((s) => s.setLearnView);
  const setLessonsOpen = useApp((s) => s.setLessonsOpen);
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
  const stageRef = useRef<HTMLElement>(null);
  // No 3D on this computer (no WebGL: the 3D view failed to start, caught by SceneBoundary): the page
  // stays usable, with the cards docked below the view as on a narrow stage (no board to pin them
  // beside). No WebGL test up front: it would open a second graphics context on every start.
  const [no3d, setNo3d] = useState<string | null>(null);
  const narrow = useNarrowStage(stageRef) || !!no3d;
  useToolsBand(stageRef);
  const showPerf = useShowPerf();
  const popupRef = useRef<HTMLDivElement>(null);
  const lessonRef = useRef<HTMLDivElement>(null);
  // The lesson's real text, invisible and at the whiteboard's size: painted onto the 3D board and
  // laid over it to take clicks while the camera rests there (Workbench).
  const [boardEl, setBoardEl] = useState<HTMLDivElement | null>(null);
  // The whiteboard's text docks beside the view while the board is off screen or too small to read.
  const [boardDockedIn3d, setBoardDocked] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  // Without the 3D room the whiteboard isn't there: the lesson shows as a card.
  const boardDocked = boardDockedIn3d || !!no3d;
  const allSteps = useApp((s) => s.allSteps);
  const viewVersion = useApp((s) => s.viewVersion);
  // The build table always shows the open project or example (a remembered project loads there; the
  // app opens in Build); the build tools only show in Build.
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

  // 20.6a: while a program runs on the build table, the whole circuit is on the board (every step
  // done), not the build step the learner was on, and the step card makes room for the run.
  const runningBuild = useRun((s) => s.run?.area === "build");
  const picked = useBoardChoice((s) => s.board);
  const tableBoard = shownBoard({ source, agent }, picked);
  const buildTable = useMemo(() => {
    if (!view) return { model: buildScene(emptyResolved(tableBoard), [], [], 0), resolved: emptyResolved(tableBoard) };
    const at = runningBuild ? view.steps.length : stepIndex;
    return { model: buildScene(view.resolved, view.build.wires, view.steps, at, runningBuild ? undefined : view.removed), resolved: view.resolved };
  }, [view, stepIndex, runningBuild, tableBoard]);
  const learnTable = useMemo(() => tutorialScene(tut), [tut]);
  // 20.6c: the Playground's hand-built circuit on the learning table, with the ghost of the next click.
  const pgBuild = usePlayground((s) => s.build);
  const pgTool = usePlayground((s) => s.tool);
  const pgHover = usePlayground((s) => s.hover);
  const pgSpot = usePlayground((s) => s.spot);
  const pgCodeOpen = usePlayground((s) => s.codeOpen);
  const pgBoard = useMemo(() => playgroundBoard(pgBuild), [pgBuild]);
  const pgTable = useMemo(() => (mode === "playground" ? withGhost(pgBoard, pgBuild, pgTool, pgHover, pgSpot) : pgBoard), [mode, pgBoard, pgBuild, pgTool, pgHover, pgSpot]);
  const playing = mode === "playground";

  // 20.6e: a lesson's "Your turn" page: the learning table is that page's own bench (kept per page),
  // built with the Playground's tools; its last hint can lay the answer over it, see-through.
  const course = COURSES[tut.course]!;
  const lessonModel = course.lessons[tut.lesson]!;
  const turnPage = mode === "learn" && !tut.intro && !tut.finished ? lessonModel.lesson.pages[tut.page] : undefined;
  const benchKey = (page: number) => `breadpilot.turn.${course.course.id}/${answerKey(lessonModel, page)}`;
  const turnKey = turnPage?.kind === "yourTurn" ? benchKey(tut.page) : "";
  // A later your-turn page goes on from the previous one's bench (add the LED to what you built).
  const seedPage = turnKey ? lessonModel.lesson.pages.slice(0, tut.page).map((p, i) => (p.kind === "yourTurn" ? i : -1)).filter((i) => i >= 0).at(-1) : undefined;
  const seedKey = seedPage !== undefined ? benchKey(seedPage) : undefined;
  useEffect(() => {
    if (turnKey) useTurnBench.getState().open(turnKey, seedKey, course.course.board);
  }, [turnKey, seedKey, course]);
  const turnBuild = useTurnBench((s) => s.build);
  const turnTool = useTurnBench((s) => s.tool);
  const turnHover = useTurnBench((s) => s.hover);
  const turnSpot = useTurnBench((s) => s.spot);
  const turnBoard = useMemo(() => playgroundBoard(turnBuild), [turnBuild]);
  const showAnswer = !!turnKey && turnOf(course, tut).answer;
  const answerBuild = turnPage?.kind === "yourTurn" ? lessonModel.builds[turnPage.circuit] : undefined;
  const turnTable = useMemo(() => {
    if (!turnKey) return null;
    const t = withGhost(turnBoard, turnBuild, turnTool, turnHover, turnSpot);
    return showAnswer && answerBuild ? withAnswer(t, answerBuild) : t;
  }, [turnKey, turnBoard, turnBuild, turnTool, turnHover, turnSpot, showAnswer, answerBuild]);
  const turning = !!turnTable;

  // A run belongs to the circuit on its table: another lesson page, lesson or project stops it.
  const learnKey = `${tut.course}/${tut.lesson}/${tut.intro ? "intro" : tut.page}`;
  useEffect(() => {
    const r = useRun.getState().run;
    if (r?.area === "learn") useRun.getState().close();
  }, [learnKey]);
  useEffect(() => {
    const r = useRun.getState().run;
    if (r?.area === "build") useRun.getState().close();
  }, [view?.build]);
  // The Playground and the lessons share the learning table: a run there stops on the way in and
  // out, and a Playground run stops when its circuit changes (it ran on the old one).
  useEffect(() => {
    if (useRun.getState().run?.area === "learn") useRun.getState().close();
  }, [playing, pgBuild]);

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
    const last = rememberedProject();
    void Promise.allSettled([checkSetup(), last ? openProject(last) : null]).then(() => setStarted(true));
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

  // ← / → are Back and Next in the lessons too (a page that waits for an answer still waits).
  useEffect(() => {
    if (mode !== "learn") return;
    const onKey = (e: KeyboardEvent) => {
      const way = lessonKey(e);
      if (!way) return;
      e.preventDefault();
      if (way === "next") useApp.getState().tutForward();
      else useApp.getState().tutBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  // While a run is in progress or a plan waits, the overlay card has the stage, not the step.
  const showSteps = mode === "build" && !!view && !agent.busy && project?.state !== "AWAIT_APPROVAL" && !runningBuild;
  const need = useMemo(() => (view ? partsNeeded(view.build) : undefined), [view]);
  // After a change, "what you need" would list the whole board: the change steps say what to add.
  const stepCard = showSteps && view ? <StepCard steps={view.steps} docked={narrow} need={view.change?.showing === "changes" ? undefined : need} hasCode={hasCode} change={view.change} board={boardShort(view.build.boardId)} /> : null;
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
      <BoardDialog />
      <LessonTree />
      <SetupDialog />
      <Tour />
      {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} aria-hidden="true" />}

      <main ref={stageRef} className="stage" id="stage" data-tour="stage" tabIndex={-1} aria-label={mode === "learn" ? "3D room: learning table and whiteboard" : playing ? "3D room: the Playground at the learning table" : "3D workbench"}>
        {!sceneReady && !no3d && (
          <div className="loading scene-loading" role="status">
            Loading the 3D workbench…
          </div>
        )}
        {no3d ? (
          <SceneFallback detail={no3d} />
        ) : (
        <SceneBoundary onFail={(m) => setNo3d(m || "The 3D view stopped.")}>
        <Suspense fallback={null}>
          <Workbench
            mode={areaOf(mode)}
            learnView={playing ? "table" : learnView}
            build={buildTable}
            learn={playing ? pgTable : turnTable ?? learnTable}
            resetSignal={resetSignal}
            onHover={setHover}
            onTarget={(t) => {
              if (playing) usePlayground.getState().click(t);
              else if (turning) useTurnBench.getState().click(t);
              else if (mode === "learn") tutTarget(t);
            }}
            onLearnPart={(ref) => (playing ? usePlayground.getState().clickPart(ref) : turning ? useTurnBench.getState().clickPart(ref) : tutExplain({ kind: "part", ref }))}
            onLearnWire={(index) => (playing ? usePlayground.getState().clickWire(index) : turning ? useTurnBench.getState().clickWire(index) : tutExplain({ kind: "wire", index }))}
            {...(playing ? { onHoverTarget: usePlayground.getState().setHover } : turning ? { onHoverTarget: useTurnBench.getState().setHover } : {})}
            popupTarget={!narrow && stepCard ? popupRef : undefined}
            whiteboardEl={boardEl}
            onWhiteboardDock={setBoardDocked}
            lessonBelow={turning}
            lessonPopupTarget={!narrow && mode === "learn" && boardDocked ? lessonRef : undefined}
            onReady={() => setSceneReady(true)}
          />
        </Suspense>
        </SceneBoundary>
        )}

        {/* Moved every frame to the current step's spot beside the board (PinToScreen). */}
        {!narrow && stepCard && (
          <div ref={popupRef} className="step-anchor">
            {stepCard}
          </div>
        )}

        <div className="stage-top">
          <div className="stage-left">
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
            <button type="button" data-tour="view" onClick={resetCamera}>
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
          </div>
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

        {playing && <PlaygroundPanel />}
        {turning && learnView === "table" && <PlaygroundPanel bench={useTurnBench} turn />}
        {playing && pgCodeOpen && <PlaygroundCode />}

        {/* Slides over the whole stage from the right; stays mounted so it can slide back out. */}
        {hasCode && codeProject && <CodeSide p={codeProject} open={showCode} />}

        {/* 20.6a: a running program's bar (Stop, errors, printed lines, sensors) over its table. */}
        <RunBar
          onShowLine={(line) => {
            if (mode === "build") {
              setCodeOpen(true);
              useRun.getState().showLine(line);
            } else if (playing) usePlayground.getState().showLine(line);
            else tutExplain({ kind: "line", line });
          }}
        />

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
