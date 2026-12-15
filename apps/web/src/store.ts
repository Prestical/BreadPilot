import { create } from "zustand";
import { PICO_2_W, type Build, type PowerMode } from "@breadpilot/circuit-core";
import { useBoardChoice } from "./boardChoice";
import type { HoverInfo } from "./scene/Workbench";
import type { LearnView } from "./scene/room/layout";
import type { Target } from "./scene/targets";
import { COURSES } from "./lessons/course";
import { progressKey, readProgress, type Answer, type Progress } from "./tutorial/player";
import * as player from "./tutorial/playerState";
import type { TutorialState } from "./tutorial/playerState";
import type { ExplainTarget } from "./tutorial/explain";
import { examplePower, loadProject } from "./demos";
import * as api from "./projects/api";
import type { SettingsTab } from "./ui/settingsTabs";

/** The same limit as the API's (apps/api/src/agent/transfer.ts). */
const IMPORT_LIMIT_BYTES = 5 * 1024 * 1024;
import type { AiChoice, ApiProject, LlmOptions, ProgressEvent, ProjectSummary } from "./projects/types";
import { projectView, type BuildView } from "./projects/view";
import { editKey, loadEdit } from "./steps/codeEdits";

/**
 * What the learner is doing (M20 20.1, 20.6c): Learn (lessons at the whiteboard and the learning
 * table, where the app always opens), Playground (building by hand at the learning table) or Build
 * (the AI builder's table).
 */
export type Mode = "learn" | "playground" | "build";
/** The table of the room a mode is at: the Playground shares the learning table. */
export const areaOf = (mode: Mode): "learn" | "build" => (mode === "build" ? "build" : "learn");
/** What the Build tab shows: a built-in example or a project made by the agent. */
export type Source = { kind: "demo"; id: string } | { kind: "agent"; id: string };

export interface AgentState {
  project: ApiProject | null;
  /** Live events of the current run (cleared when a new run starts). */
  events: ProgressEvent[];
  /** A request is in flight or the pipeline is running. */
  busy: boolean;
  /** When the current run started (for the elapsed-time counter). */
  startedAt: number | null;
  error: string | null;
  list: ProjectSummary[];
  /** M11 11.5: so an empty list isn't shown as "no projects" while loading or when loading failed. */
  listState: "loading" | "ok" | "error";
}

export type { TutorialState };

interface AppState {
  mode: Mode;
  /** In Learn: looking at the whiteboard or at the learning table. */
  learnView: LearnView;
  resetSignal: number;
  hover: HoverInfo | null;
  source: Source;
  stepIndex: number;
  /** M9: after a change, show all build steps instead of only the changes. */
  allSteps: boolean;
  /** M9: an older version shown read-only (its 3D board and steps); null = the current version. */
  viewVersion: number | null;
  /** The right-hand Code panel (shown when the open project has code). */
  codeOpen: boolean;
  /** Narrow screens: the project sidebar is a drawer. */
  sidebarOpen: boolean;
  /** The Settings dialog. */
  settingsOpen: boolean;
  /** The Settings tab shown when it opens. */
  settingsTab: SettingsTab;
  /** M11: the "Supported parts" list. */
  partsOpen: boolean;
  /** M20: the lessons tree (courses and their lessons). */
  lessonsOpen: boolean;
  /** The first-run setup (shown until it's finished or skipped). */
  setupOpen: boolean;
  /** The guided tour of the app (starts once after the setup; Settings can replay it). */
  tourOpen: boolean;
  /** Text in the prompt bar (example chips fill it in). */
  draft: string;
  /** Power wiring for examples and new projects (an agent project keeps its own `power`). */
  power: PowerMode;
  /** The model for new projects, picked by the user on the start screen (default: local). */
  ai: AiChoice;
  /** What the API offers (null until loaded, or when the API can't be reached). */
  aiOptions: LlmOptions | null;
  agent: AgentState;
  tut: TutorialState;

  setMode(mode: Mode): void;
  /** The user goes to Build (M22): the board pop-up comes first, unless the AI is working there. */
  enterBuild(): void;
  /** Picks a board in the pop-up. In Build a project or example keeps its own board, so another board starts a new project. */
  chooseBoard(id: string): void;
  setLearnView(view: LearnView): void;
  resetCamera(): void;
  setHover(h: HoverInfo | null): void;
  openDemo(id: string): void;
  setStep(i: number): void;
  setAllSteps(all: boolean): void;
  setCodeOpen(open: boolean): void;
  setSidebarOpen(open: boolean): void;
  /** `tab`: open on that tab (e.g. OpenAI from the model menu's 🔒); else the last one. */
  setSettingsOpen(open: boolean, tab?: SettingsTab): void;
  setSettingsTab(tab: SettingsTab): void;
  setPartsOpen(open: boolean): void;
  setLessonsOpen(open: boolean): void;
  setSetupOpen(open: boolean): void;
  setTourOpen(open: boolean): void;
  setDraft(text: string): void;
  /** Leaves the open project with an error banner hidden. */
  dismissError(): void;
  setPower(power: PowerMode): Promise<void>;
  setAi(ai: AiChoice): void;
  loadAiOptions(): Promise<void>;
  /** Opens the first-run setup, or else the tour, if it hasn't been finished or skipped yet. */
  checkSetup(): Promise<void>;
  startIdea(idea: string): Promise<void>;
  openProject(id: string): Promise<void>;
  approve(feedback?: string): Promise<void>;
  /** M9: a change to the open finished project (the prompt bar inside a project), with the model chosen now. */
  revise(request: string, useEdits: boolean): Promise<void>;
  /** M9: drops a change that waits for approval. */
  cancelChange(): Promise<void>;
  /** M9: brings back an older version as a new version. */
  restoreVersion(n: number): Promise<void>;
  setViewVersion(n: number | null): void;
  retry(): Promise<void>;
  /** Stops the running project at its current model call. */
  stop(): Promise<void>;
  refreshList(): Promise<void>;
  /** Deletes a project for good; if it's the open one, the new-idea screen is shown. */
  removeProject(id: string): Promise<void>;
  /** M11: opens an exported project file as a new project. */
  importProjectFile(file: File): Promise<void>;
  newProject(): void;
  /** Lessons (M20 20.4b): a page of the current lesson. */
  tutGo(page: number): void;
  /** Another lesson of the course (its start screen). */
  tutLesson(lesson: number): void;
  /** Another course (its saved progress). */
  tutCourse(course: number): void;
  /** From the lessons tree: that course's lesson, at its start screen, in Learn. */
  openLesson(course: number, lesson: number): void;
  /** Leaves the start screen, at `fromPage` to continue where the learner left off. */
  tutStart(fromPage?: number): void;
  tutNext(): void;
  /** The → key: Next, and also the start and end screens' main button. */
  tutForward(): void;
  /** "Your turn" pages (20.6e): check the learner's circuit, show the next hint, lay the answer on the table. */
  tutTurnCheck(build: Build): void;
  tutTurnHint(): void;
  tutTurnAnswer(): void;
  tutBack(): void;
  tutTarget(t: Target): void;
  /** A choice on a question page; choosing saves it. */
  tutAnswer(a: Pick<Partial<Answer>, "choice" | "reason">): void;
  /** 20.4e: explain a part, wire, pin or code line (null closes it; the same one again toggles). */
  tutExplain(e: ExplainTarget | null): void;
}

const PROJECT_KEY = "breadpilot.project";
const POWER_KEY = "breadpilot.power";
const AI_KEY = "breadpilot.ai";

function loadAi(): AiChoice {
  try {
    return localStorage.getItem(AI_KEY) === "openai" ? "openai" : "local";
  } catch {
    return "local";
  }
}

function loadPower(): PowerMode {
  try {
    return localStorage.getItem(POWER_KEY) === "direct" ? "direct" : "rails";
  } catch {
    return "rails";
  }
}

function remember(id: string | null) {
  try {
    if (id) localStorage.setItem(PROJECT_KEY, id);
    else localStorage.removeItem(PROJECT_KEY);
  } catch {
    /* not remembered across reloads */
  }
}

export function rememberedProject(): string | null {
  try {
    return localStorage.getItem(PROJECT_KEY);
  } catch {
    return null;
  }
}

/** The power wiring shown now: the open agent project's own choice, otherwise the preference. */
export function currentPower(s: Pick<AppState, "source" | "agent" | "power">): PowerMode {
  const p = s.agent.project;
  if (s.source.kind === "demo") return examplePower(s.source.id, s.power);
  return s.source.kind === "agent" && p && p.id === s.source.id ? (p.power ?? "rails") : s.power;
}

/** The board on the build table: the open project's own, an example's Pico, otherwise the one picked for the next idea (M22). */
export function shownBoard(s: Pick<AppState, "source" | "agent">, picked: string): string {
  if (s.source.kind === "demo") return PICO_2_W.id;
  const p = s.agent.project;
  return p && p.id === s.source.id ? p.board : picked;
}

/** The build the 3D view and step player show right now (null: nothing to build yet). */
export function activeBuild(s: Pick<AppState, "source" | "agent" | "power"> & { allSteps?: boolean; viewVersion?: number | null }): BuildView | null {
  if (s.source.kind === "demo") return loadProject(s.source.id, s.power);
  const p = s.agent.project;
  if (!p || p.id !== s.source.id) return null;
  // M9: an older version, read-only: its own board and steps.
  const old = viewedVersion(p, s.viewVersion ?? null);
  const v = old ? projectView({ id: `${p.id}@v${old.n}`, updatedAt: old.createdAt, build: old.build }, s.allSteps) : projectView(p, s.allSteps);
  return v.kind === "build" ? v.view : null;
}

/** The version the project shows now: the one restored last, else the newest. */
export const currentVersionOf = (p: Pick<ApiProject, "versions" | "currentVersion">) => p.currentVersion ?? p.versions?.at(-1)?.n;

/** The other version being viewed, if it exists, has a build and isn't the current one. */
export function viewedVersion(p: ApiProject, n: number | null) {
  if (n === null) return null;
  const v = p.versions?.find((x) => x.n === n);
  return v?.build && v.n !== currentVersionOf(p) ? v : null;
}

let stopWatching: (() => void) | null = null;

const COURSE_KEY = "breadpilot.lessons.course";

/** The course for the picked board: the one the learner had open (by id), else the board's first, else the first. */
function lastCourse(board = useBoardChoice.getState().board): number {
  const first = Math.max(0, COURSES.findIndex((c) => c.course.board === board));
  try {
    const id = localStorage.getItem(COURSE_KEY);
    const i = COURSES.findIndex((c) => c.course.id === id && c.course.board === board);
    return i >= 0 ? i : first;
  } catch {
    return first;
  }
}

/** A course's saved progress (per course id + version, on this computer only). */
export function courseProgress(course: number): Progress {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(progressKey(COURSES[course]!));
  } catch {
    /* private mode: start fresh */
  }
  return readProgress(raw, COURSES[course]!);
}

/** Lesson progress, saved on this computer only (per course id + version). */
function loadTut(course = lastCourse()): TutorialState {
  return player.initialTut(course, courseProgress(course));
}

function saveTut(t: TutorialState) {
  try {
    localStorage.setItem(progressKey(COURSES[t.course]!), JSON.stringify(player.progressOf(t)));
    localStorage.setItem(COURSE_KEY, COURSES[t.course]!.course.id);
  } catch {
    /* private mode: progress just isn't remembered */
  }
}

export const useApp = create<AppState>((set, get) => {
  const setTut = (tut: TutorialState) => {
    if (tut === get().tut) return;
    set({ tut });
    saveTut(tut);
  };
  const patchAgent = (patch: Partial<AgentState>) => set((s) => ({ agent: { ...s.agent, ...patch } }));

  /** Shows a project; when it's running, follows its events stream until it's done. */
  const show = (p: ApiProject, fresh: boolean) => {
    stopWatching?.();
    stopWatching = null;
    const prev = get().agent.project;
    const keepStep = !fresh && prev?.id === p.id && prev.updatedAt === p.updatedAt;
    set((s) => ({
      source: { kind: "agent", id: p.id },
      stepIndex: keepStep ? s.stepIndex : 0,
      allSteps: keepStep ? s.allSteps : false,
      viewVersion: keepStep ? s.viewVersion : null,
      agent: { ...s.agent, project: p, busy: p.running, error: null, ...(fresh ? { events: [], startedAt: p.running ? Date.now() : null } : {}) },
    }));
    remember(p.id);
    if (!p.running) return;
    stopWatching = api.watchProject(p.id, {
      snapshot: (snap) => {
        if (get().agent.project?.id !== p.id) return;
        const events = get().agent.events;
        patchAgent({ project: snap, ...(snap.current && !events.length ? { events: [snap.current] } : {}) });
      },
      progress: (e) => {
        if (get().agent.project?.id !== p.id) return;
        const project = get().agent.project;
        patchAgent({ events: [...get().agent.events, e], ...(e.usage && project ? { project: { ...project, usage: e.usage } } : {}) });
      },
      done: (final) => {
        stopWatching = null;
        if (get().agent.project?.id !== p.id) return;
        // The Code panel stays closed: open, it covers the step pop-ups. The last step leads to it.
        set((s) => ({ stepIndex: 0, allSteps: false, viewVersion: null, agent: { ...s.agent, project: final, busy: false, startedAt: null } }));
        void get().refreshList();
      },
      error: (message) => {
        stopWatching = null;
        patchAgent({ busy: false, startedAt: null, error: message });
        // The run may still have finished: reload what's stored.
        void api.getProject(p.id).then((latest) => get().agent.project?.id === p.id && patchAgent({ project: latest, busy: latest.running }), () => {});
      },
    });
  };

  const act = async (request: () => Promise<ApiProject>) => {
    patchAgent({ busy: true, error: null, events: [], startedAt: Date.now() });
    try {
      show(await request(), true);
      void get().refreshList();
    } catch (err) {
      patchAgent({ busy: false, startedAt: null, error: (err as Error).message });
    }
  };

  return {
  // Opens in Build (user, 04/12/2026: "more recognizable for the old users"; it opened in Learn from
  // 27/11/2026); a remembered project loads on the build table, the lessons are one click away.
  mode: "build",
  learnView: "board",
  resetSignal: 0,
  hover: null,
  // Start on the new-idea form; the examples are one click away in the project pane.
  source: { kind: "agent", id: "" },
  stepIndex: 0,
  allSteps: false,
  viewVersion: null,
  codeOpen: false,
  sidebarOpen: false,
  settingsOpen: false,
  settingsTab: "local",
  partsOpen: false,
  lessonsOpen: false,
  setupOpen: false,
  tourOpen: false,
  draft: "",
  power: loadPower(),
  ai: loadAi(),
  aiOptions: null,
  agent: { project: null, events: [], busy: false, startedAt: null, error: null, list: [], listState: "loading" },
  tut: loadTut(),

  setMode: (mode) => set({ mode, hover: null }),
  enterBuild: () => {
    get().setMode("build");
    if (!get().agent.busy) useBoardChoice.getState().openPicker();
  },
  chooseBoard: (id) => {
    const s = get();
    const now = shownBoard(s, useBoardChoice.getState().board);
    useBoardChoice.getState().setBoard(id);
    const open = s.source.kind === "demo" || (!!s.agent.project && s.agent.project.id === s.source.id);
    if (s.mode === "build" && open && now !== id) get().newProject();
  },
  setLearnView: (learnView) => set({ learnView, hover: null }),
  resetCamera: () => set((s) => ({ resetSignal: s.resetSignal + 1 })),
  setHover: (hover) => set({ hover }),
  openDemo: (id) => {
    stopWatching?.();
    stopWatching = null;
    remember(null);
    set((s) => ({ mode: "build", sidebarOpen: false, source: { kind: "demo", id }, stepIndex: 0, agent: { ...s.agent, project: null, busy: false, events: [], startedAt: null, error: null } }));
  },
  setStep: (i) => {
    const max = (activeBuild(get())?.steps.length ?? 1) - 1;
    const stepIndex = Math.max(0, Math.min(max, i));
    // Moving through the wiring closes the Code panel: open, it leaves the step pop-up no room and
    // it lands on the circuit. "</> Code" or the last step's "Put it on your Pico" open it again.
    set((s) => ({ stepIndex, codeOpen: stepIndex === s.stepIndex ? s.codeOpen : false }));
  },
  setAllSteps: (all) => set({ allSteps: all, stepIndex: 0 }),
  setCodeOpen: (codeOpen) => set({ codeOpen }),
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  setSettingsOpen: (settingsOpen, tab) => set({ settingsOpen, sidebarOpen: false, ...(tab ? { settingsTab: tab } : {}) }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setPartsOpen: (partsOpen) => set({ partsOpen, sidebarOpen: false }),
  setLessonsOpen: (lessonsOpen) => set({ lessonsOpen, sidebarOpen: false }),
  setSetupOpen: (setupOpen) => set({ setupOpen }),
  // The tour points at the build screen's parts, so it starts there with the sidebar visible.
  setTourOpen: (tourOpen) => set(tourOpen ? { tourOpen, mode: "build", settingsOpen: false, codeOpen: false } : { tourOpen }),
  setDraft: (draft) => set({ draft }),
  dismissError: () => patchAgent({ error: null }),
  startIdea: (idea) => {
    set({ mode: "build" });
    return act(() => api.startProject(idea, get().power, get().ai, useBoardChoice.getState().board));
  },
  setAi: (ai) => {
    try {
      localStorage.setItem(AI_KEY, ai);
    } catch {
      /* not remembered across reloads */
    }
    set({ ai });
  },
  checkSetup: async () => {
    try {
      const s = await api.getSettings();
      if (!s.setupDone) set({ setupOpen: true });
      else if (!s.tourDone) get().setTourOpen(true);
    } catch {
      /* the status line already says when the app's server can't be reached */
    }
  },
  loadAiOptions: async () => {
    try {
      const aiOptions = await api.getLlmOptions();
      // A remembered OpenAI choice falls back to the local model when the key is gone.
      set((s) => ({ aiOptions, ai: s.ai === "openai" && !aiOptions.openai.available ? "local" : s.ai }));
    } catch {
      set({ aiOptions: null });
    }
  },
  setPower: async (power) => {
    // The choice is also the default for examples and the next new project.
    try {
      localStorage.setItem(POWER_KEY, power);
    } catch {
      /* not remembered across reloads */
    }
    set({ power });
    const s = get();
    const p = s.source.kind === "agent" ? s.agent.project : null;
    if (!p || p.id !== s.source.id || (p.power ?? "rails") === power) {
      get().setStep(get().stepIndex); // clamp: the example's step count may differ
      return;
    }
    patchAgent({ busy: true, error: null });
    try {
      const updated = await api.setProjectPower(p.id, power);
      if (get().agent.project?.id !== p.id) return;
      patchAgent({ project: updated, busy: false });
      get().setStep(get().stepIndex);
    } catch (err) {
      patchAgent({ busy: false, error: (err as Error).message });
    }
  },
  approve: async (feedback) => {
    const id = get().agent.project?.id;
    if (id) await act(() => api.approveProject(id, feedback));
  },
  revise: async (request, useEdits) => {
    const p = get().agent.project;
    if (!p?.build) return;
    // "Start from my edited code": the edits saved for the version that is current now.
    const edited = useEdits ? loadEdit(editKey(p), p.build.code ?? "") : null;
    set({ viewVersion: null });
    await act(() => api.reviseProject(p.id, request, get().ai, edited ?? undefined));
  },
  cancelChange: async () => {
    const id = get().agent.project?.id;
    if (id) await act(() => api.cancelChange(id));
  },
  restoreVersion: async (n) => {
    const id = get().agent.project?.id;
    set({ viewVersion: null });
    if (id) await act(() => api.restoreVersion(id, n));
  },
  setViewVersion: (n) => set({ viewVersion: n, stepIndex: 0, allSteps: false }),
  stop: async () => {
    const id = get().agent.project?.id;
    if (!id) return;
    try {
      await api.stopProject(id);
    } catch (err) {
      patchAgent({ error: (err as Error).message });
    }
  },
  retry: async () => {
    const id = get().agent.project?.id;
    if (id) await act(() => api.retryProject(id));
  },
  openProject: async (id) => {
    patchAgent({ error: null });
    try {
      show(await api.getProject(id), true);
    } catch (err) {
      if ((err as api.ApiError).status === 404) remember(null);
      patchAgent({ error: (err as Error).message });
    }
  },
  removeProject: async (id) => {
    try {
      await api.deleteProject(id);
    } catch (err) {
      // Already gone (404) is fine: just refresh the list.
      if ((err as api.ApiError).status !== 404) {
        patchAgent({ error: (err as Error).message });
        return;
      }
    }
    const s = get();
    if (s.source.kind === "agent" && s.source.id === id) s.newProject();
    else if (rememberedProject() === id) remember(null);
    patchAgent({ list: get().agent.list.filter((x) => x.id !== id) });
    void get().refreshList();
  },
  importProjectFile: async (file) => {
    patchAgent({ error: null });
    try {
      if (file.size > IMPORT_LIMIT_BYTES) throw new Error(`“${file.name}” is too big to be a BreadPilot project file.`);
      let data: unknown;
      try {
        data = JSON.parse(await file.text());
      } catch {
        throw new Error(`“${file.name}” isn't a BreadPilot project file (export one with Export in a project).`);
      }
      const p = await api.importProject(data);
      get().setMode("build");
      get().setSidebarOpen(false);
      await get().openProject(p.id);
      void get().refreshList();
    } catch (err) {
      patchAgent({ error: `Couldn't open the project file: ${(err as Error).message}` });
    }
  },
  refreshList: async () => {
    try {
      patchAgent({ list: await api.listProjects(), listState: "ok" });
    } catch {
      // Projects already shown stay; an empty list says it couldn't load (not "no projects").
      patchAgent({ listState: "error" });
    }
  },
  newProject: () => {
    // From Learn or the Playground this enters Build: the board pop-up comes first there too.
    if (get().mode !== "build") useBoardChoice.getState().openPicker();
    stopWatching?.();
    stopWatching = null;
    remember(null);
    set((s) => ({ mode: "build", sidebarOpen: false, source: { kind: "agent", id: "" }, stepIndex: 0, agent: { ...s.agent, project: null, busy: false, events: [], startedAt: null, error: null } }));
  },

  tutGo: (page) => setTut(player.goPage(get().tut, page)),
  tutLesson: (lesson) => setTut(player.goLesson(get().tut, lesson)),
  tutCourse: (course) => setTut(loadTut(course)),
  openLesson: (course, lesson) => {
    // A lesson belongs to its board: opening one picks that board (M22).
    useBoardChoice.getState().setBoard(COURSES[course]!.course.board);
    const t = course === get().tut.course ? get().tut : loadTut(course);
    setTut(player.goLesson(t, lesson));
    set({ mode: "learn", lessonsOpen: false, sidebarOpen: false, hover: null });
  },
  tutStart: (fromPage) => setTut(player.start(get().tut, fromPage)),
  tutNext: () => setTut(player.next(COURSES[get().tut.course]!, get().tut)),
  tutForward: () => setTut(player.forward(COURSES[get().tut.course]!, get().tut)),
  tutBack: () => setTut(player.back(COURSES[get().tut.course]!, get().tut)),
  tutTarget: (target) => setTut(player.target(COURSES[get().tut.course]!, get().tut, target)),
  tutAnswer: (a) => setTut(player.answer(COURSES[get().tut.course]!, get().tut, a)),
  tutExplain: (e) => setTut(player.explainAt(get().tut, e)),
  tutTurnCheck: (build) => setTut(player.turnCheck(COURSES[get().tut.course]!, get().tut, build)),
  tutTurnHint: () => setTut(player.turnHint(COURSES[get().tut.course]!, get().tut)),
  tutTurnAnswer: () => setTut(player.turnAnswer(COURSES[get().tut.course]!, get().tut)),
  };
});

// M22: Learn follows the microcontroller button: another board opens that board's course where it was left.
useBoardChoice.subscribe((now, before) => {
  if (now.board === before.board || COURSES[useApp.getState().tut.course]!.course.board === now.board) return;
  const course = lastCourse(now.board);
  if (COURSES[course]!.course.board === now.board) useApp.getState().tutCourse(course);
});
