// One view per lesson page kind (M20 20.4b). `compact` is the card beside the learning table, the
// only copy with live tools (Try it, the code editor, Build for Pico): the whiteboard copy is painted
// onto the 3D board, so it shows text and buttons only.
import { useMemo, useState } from "react";
import { checkCode, driversFor, getBoard, getComponent, PICO_2_W, type Build } from "@breadpilot/circuit-core";
import type { CodePage, ImageRef, Page, PredictPage, ReadPage, RealPage, MeetPage, RunPage, BuildPage, ExplainPage, YourTurnPage } from "@breadpilot/lessons";
import { useTurnBench } from "../playground/playgroundStore";
import { canShowAnswer } from "./turn";
import { useApp } from "../store";
import { RunButton } from "../run/RunBar";
import { isArduinoBoard, type Precompiled } from "../run/uno";
import { UnoActions, type UnoProblem } from "../run/UnoActions";
import { ImageSlot } from "../ui/ImageSlot";
import { Icon } from "../ui/Icon";
import { partsNeeded } from "../projects/parts";
import { PicoBuild } from "../steps/PicoBuild";
import type { CourseModel, LessonModel } from "../lessons/course";
import { answerKey, PLAYABLE, questionOf, revealsLater, stepsOf } from "./player";
import { explain, linesOfPart } from "./explain";
import { tableBuild, turnOf } from "./playerState";
import { RichText } from "./RichText";


export const STAGE_TITLE: Record<CodePage["stage"], string> = { predict: "Predict", run: "Run", investigate: "Investigate", modify: "Modify", make: "Make" };

/** A page's name in the page list. */
export function pageTitle(page: Page): string {
  switch (page.kind) {
    case "tour":
    case "read":
      return page.title;
    case "meet":
      return page.title ?? `Meet the ${getComponent(page.part)?.name ?? page.part}`;
    case "predict":
      return "Predict";
    case "build":
      return "Build it";
    case "run":
      return "Run it";
    case "explain":
      return "Explain";
    case "code":
      return `The code: ${STAGE_TITLE[page.stage].toLowerCase()}`;
    case "real":
      return "Build it for real";
    case "measure":
      return "Measure";
    case "yourTurn":
      return "Your turn";
    case "challenge":
      return "Challenge";
    case "pdf":
      return "Slides";
  }
}

interface Ctx {
  course: CourseModel;
  lm: LessonModel;
  page: number;
  step: number;
  compact: boolean;
}

function Image({ img, course }: { img: ImageRef; course: CourseModel }) {
  return <ImageSlot src={course.images[img.image]} alt={img.alt} {...(img.caption ? { caption: img.caption } : {})} {...(img.aspect ? { aspect: img.aspect } : {})} />;
}

function Points({ points }: { points: string[] }) {
  return (
    <ul className="lesson-points">
      {points.map((p, i) => (
        <li key={i}>
          {/* A real character, not a list marker: the whiteboard painter draws text only. */}
          <span className="bullet" aria-hidden="true">•</span>
          <span>
            <RichText text={p} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReadView({ p, c }: { p: ReadPage; c: Ctx }) {
  return (
    <>
      <h2>
        <RichText text={p.title} />
      </h2>
      <div className={p.image ? "lesson-read with-image" : "lesson-read"}>
        <Points points={p.points} />
        {p.image && !c.compact && <Image img={p.image} course={c.course} />}
      </div>
      {p.why && (
        <p className="lesson-why">
          <strong>Why it matters:</strong> <RichText text={p.why} />
        </p>
      )}
      {p.more && <More points={p.more} />}
    </>
  );
}

/** Details behind a button (not <details>: the whiteboard painter would draw its hidden text). */
function More({ points }: { points: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lesson-more">
      <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Less" : "More"}
      </button>
      {open && <Points points={points} />}
    </div>
  );
}

function MeetView({ p, c }: { p: MeetPage; c: Ctx }) {
  return (
    <>
      <h2>{pageTitle(p)}</h2>
      {p.points && <Points points={p.points} />}
      {!c.compact && (p.image || p.symbol) && (
        <div className="lesson-pictures">
          {p.image && <Image img={p.image} course={c.course} />}
          {p.symbol && <Image img={p.symbol} course={c.course} />}
        </div>
      )}
    </>
  );
}

/** Choices as buttons (painted on the whiteboard like any button; radios wouldn't be). */
function Choices({ choices, picked, right, locked, onPick, label }: { choices: string[]; picked: number | undefined; right?: number; locked: boolean; onPick: (i: number) => void; label: string }) {
  return (
    <div className="choices" role="radiogroup" aria-label={label}>
      {choices.map((ch, i) => {
        const mark = right === undefined ? "" : i === right ? " right" : i === picked ? " wrong" : "";
        return (
          <button key={i} type="button" role="radio" aria-checked={picked === i} className={`choice${picked === i ? " picked" : ""}${mark}`} disabled={locked} onClick={() => onPick(i)}>
            <RichText text={ch} />
          </button>
        );
      })}
    </div>
  );
}

function QuestionView({ p, c }: { p: PredictPage | ExplainPage | CodePage; c: Ctx }) {
  const tutAnswer = useApp((s) => s.tutAnswer);
  const answers = useApp((s) => s.tut.answers);
  const q = questionOf(p)!;
  const a = answers[answerKey(c.lm, c.page)];
  const locked = !!a?.locked;
  const predict = p.kind === "predict" ? p : undefined;
  const later = predict && revealsLater(c.lm, c.page);
  const reveal = locked && !later;
  const ready = (a?.choice ?? -1) >= 0 && (!predict?.reasons || (a?.reason ?? -1) >= 0);

  // An explain page looks back at its prediction: what the learner said, and what really happens.
  let before = null;
  if (p.kind === "explain") {
    const at = c.lm.lesson.pages.findIndex((x) => x.id === p.predict);
    const pred = c.lm.lesson.pages[at];
    const was = at >= 0 ? answers[answerKey(c.lm, at)] : undefined;
    if (pred?.kind === "predict") {
      before = (
        <div className={`feedback ${was?.choice === pred.answer ? "good" : "info"}`}>
          <p>
            <strong>You predicted:</strong> {was && was.choice >= 0 ? <RichText text={pred.choices[was.choice]!} /> : "nothing yet"}
          </p>
          <p>
            <strong>What happens:</strong> <RichText text={pred.choices[pred.answer]!} />
          </p>
        </div>
      );
    }
  }

  return (
    <>
      {before}
      <p className="lesson-question">
        <RichText text={q.question} />
      </p>
      <Choices choices={q.choices} picked={a?.choice} right={reveal ? q.answer : undefined} locked={locked} label="Your answer" onPick={(choice) => tutAnswer({ choice })} />
      {predict?.reasons && (
        <>
          <p className="lesson-question small">Why?</p>
          <Choices choices={predict.reasons} picked={a?.reason} right={reveal ? predict.reasonAnswer : undefined} locked={locked} label="Your reason" onPick={(reason) => tutAnswer({ reason })} />
        </>
      )}
      {predict?.sure && !locked && (
        <div className="row sure-row" role="group" aria-label="How sure are you?">
          <button type="button" aria-pressed={a?.sure === true} onClick={() => tutAnswer({ sure: true })}>
            I'm sure
          </button>
          <button type="button" aria-pressed={a?.sure === false} onClick={() => tutAnswer({ sure: false })}>
            I'm guessing
          </button>
        </div>
      )}
      {!locked ? (
        <button type="button" className="primary lock-btn" disabled={!ready} onClick={() => tutAnswer({ locked: true })}>
          Lock in my answer
        </button>
      ) : later ? (
        <p className="task">
          <Icon name="check" /> Locked in. Keep going to see what really happens.
        </p>
      ) : (
        <p className={`feedback ${a!.choice === q.answer ? "good" : "bad"}`} role="status">
          {a!.choice === q.answer ? "Right." : "Not quite: the right answer is marked."}
        </p>
      )}
    </>
  );
}

function BuildView({ p, c }: { p: BuildPage; c: Ctx }) {
  const build = c.lm.builds[p.circuit];
  if (!build) return <p>This circuit can't be shown.</p>;
  const steps = stepsOf(build);
  const s = steps[c.step];
  const notes = (p.notes ?? []).filter((n) => n.step === c.step + 1);
  return (
    <>
      <h2>{s?.title ?? "Build it"}</h2>
      {s && <p>{s.text}</p>}
      {s?.dsl && <code className="dsl">{s.dsl}</code>}
      {s?.why && <p className="small muted">{s.why}</p>}
      {notes.map((n, i) => (
        <p key={i} className="lesson-note">
          <RichText text={n.text} />
        </p>
      ))}
    </>
  );
}

function useDrivers(build: Build | undefined) {
  return useMemo(() => {
    const drivers = build ? driversFor(build.parts.map((x) => x.type)) : [];
    return { drivers, files: Object.fromEntries(drivers.map((d) => [d.file, d.source])) };
  }, [build]);
}

/** Runs the program on the 3D learning table (20.6a): the board shows it, the run bar controls it. */
function TryItHere({ code, build, title, program }: { code: string; build: Build; title: string; program?: Precompiled | undefined }) {
  const { files } = useDrivers(build);
  if (isArduinoBoard(build.boardId)) return <UnoTry code={code} build={build} title={title} program={program} only="run" />;
  return <RunButton title={title} code={code} build={build} files={files} area="learn" blocked={null} />;
}

/** The same for an Arduino Uno R3 lesson: its own programs come compiled; a changed one is compiled by the app. */
function UnoTry({ code, build, title, program, only }: { code: string; build: Build; title: string; program?: Precompiled | undefined; only: "run" | "send" }) {
  const [problems, setProblems] = useState<UnoProblem[]>([]);
  return (
    <>
      <UnoActions title={title} area="learn" code={code} build={build} precompiled={program} blocked={null} only={only} onStart={() => {}} onProblems={setProblems} />
      {problems.length > 0 && (
        <div className="feedback bad" role="status">
          <ul>
            {problems.map((p, i) => (
              <li key={i}>
                {p.line ? `Line ${p.line}: ` : ""}
                {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

/** The compiled program of a lesson's code entry (Uno courses). */
const programOf = (c: Ctx, code: string) => c.course.programs[`${c.lm.lesson.id}--${code}`];

function AtTheTable() {
  return (
    <p className="task">
      <Icon name="chip" /> This one happens at the learning table.
    </p>
  );
}

function RunView({ p, c }: { p: RunPage; c: Ctx }) {
  const entry = c.lm.lesson.code?.[p.code];
  const build = entry ? c.lm.builds[entry.circuit] : undefined;
  return (
    <>
      <h2>Run it</h2>
      {p.try && (
        <>
          <p className="small muted">Try this:</p>
          <Points points={p.try} />
        </>
      )}
      {!c.compact ? <AtTheTable /> : entry && build ? <TryItHere code={entry.source} build={build} title={c.lm.lesson.title} program={programOf(c, p.code)} /> : null}
    </>
  );
}

/**
 * The program, every line clickable (20.4e): a click explains the line and lights up the pins and
 * parts it controls; lines with a lesson note are tinted; `marked` lines belong to the part the
 * learner clicked in 3D.
 */
function Listing({ name, source, notes, focus, marked, onFocus }: { name: string; source: string; notes?: Map<number, string>; focus?: number; marked?: number[]; onFocus?: (line: number) => void }) {
  return (
    <ol className="code-listing" aria-label={name}>
      {source.replace(/\n$/, "").split("\n").map((line, i) => {
        const n = i + 1;
        const note = notes?.get(n);
        const cls = [note ? "has-note" : "", focus === n ? "focus" : "", marked?.includes(n) ? "marked" : ""].filter(Boolean).join(" ");
        return (
          <li key={n} className={cls}>
            {onFocus && line.trim() ? (
              <button type="button" onClick={() => onFocus(n)} aria-pressed={focus === n} aria-label={`Line ${n}: ${line.trim()}${note ? `. ${note}` : ""}`}>
                <code>{line || " "}</code>
              </button>
            ) : (
              <code>{line || " "}</code>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CodeView({ p, c }: { p: CodePage; c: Ctx }) {
  const entry = c.lm.lesson.code?.[p.code];
  const build = entry ? c.lm.builds[entry.circuit] : undefined;
  const notes = useMemo(() => new Map((p.lines ?? []).map((l) => [l.line, l.text])), [p.lines]);
  const explainNow = useApp((s) => s.tut.explain);
  const tutExplain = useApp((s) => s.tutExplain);
  const focus = explainNow?.kind === "line" ? explainNow.line : undefined;
  const marked = useMemo(() => (explainNow?.kind === "part" && entry && build ? linesOfPart(entry.source, build, explainNow.ref) : undefined), [explainNow, entry, build]);
  const [draft, setDraft] = useState(entry?.source ?? "");
  const [checked, setChecked] = useState<ReturnType<typeof checkCode> | null>(null);
  if (!entry || !build) return <p>This program can't be shown.</p>;
  const editing = p.stage === "modify" || p.stage === "make";
  const file = isArduinoBoard(build.boardId) ? "sketch.ino" : "main.py";
  return (
    <>
      <p className="eyebrow">The code · {STAGE_TITLE[p.stage]}</p>
      {p.stage === "predict" && <QuestionView p={p} c={c} />}
      {p.task && (
        <p className="lesson-question">
          <RichText text={p.task} />
        </p>
      )}
      {!c.compact ? (
        <AtTheTable />
      ) : editing ? (
        <>
          <textarea className="code-edit lesson-edit" value={draft} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={`Edit ${file}`} rows={Math.min(14, draft.split("\n").length + 1)} onChange={(e) => (setDraft(e.target.value), setChecked(null))} />
          <div className="row">
            <button type="button" onClick={() => setChecked(checkCode(draft, build, getBoard(build.boardId) ?? PICO_2_W))}>
              Check my code
            </button>
            <button type="button" onClick={() => (setDraft(entry.source), setChecked(null))}>
              Start over
            </button>
          </div>
          {checked && (
            <div className={`feedback ${checked.issues.some((i) => i.severity === "error") ? "bad" : "good"}`} role="status">
              {checked.issues.filter((i) => i.severity === "error").length === 0 ? (
                <p>
                  <strong>✓ It matches the wiring.</strong> Run it to see what it does.
                </p>
              ) : (
                <ul>
                  {checked.issues
                    .filter((i) => i.severity === "error")
                    .map((i, n) => (
                      <li key={n}>{i.message}</li>
                    ))}
                </ul>
              )}
            </div>
          )}
          {p.checks?.claims && (
            <>
              <p className="small muted">It should:</p>
              <ul className="lesson-points small">
                {p.checks.claims.map((cl, i) => (
                  <li key={i}>
                    when {cl.when}, {cl.then}
                  </li>
                ))}
              </ul>
            </>
          )}
          <TryItHere code={draft} build={build} title={c.lm.lesson.title} program={programOf(c, p.code)} />
        </>
      ) : (
        <>
          <p className="small muted">Click a line to see what it does and what it controls.</p>
          <Listing name={file} source={entry.source} notes={notes} focus={focus} {...(marked ? { marked } : {})} onFocus={(line) => tutExplain({ kind: "line", line })} />
          {p.stage === "run" && <TryItHere code={entry.source} build={build} title={c.lm.lesson.title} program={programOf(c, p.code)} />}
        </>
      )}
    </>
  );
}

function RealView({ p, c }: { p: RealPage; c: Ctx }) {
  const build = c.lm.builds[p.circuit];
  const code = p.code ? c.lm.lesson.code?.[p.code] : undefined;
  const { drivers } = useDrivers(build);
  if (!build) return null;
  return (
    <>
      <h2>Build it for real</h2>
      <p className="small muted">You need:</p>
      <ul className="lesson-points small">
        {partsNeeded(build).map((n, i) => (
          <li key={i}>
            {n.count} × {n.name}
            {n.detail ? ` (${n.detail})` : ""}
          </li>
        ))}
      </ul>
      <p className="small muted">On the real board:</p>
      <Points points={p.expect} />
      {c.compact && code && isArduinoBoard(build.boardId) && <UnoTry code={code.source} build={build} title={c.lm.lesson.title} program={programOf(c, p.code!)} only="send" />}
      {c.compact && code && !isArduinoBoard(build.boardId) && <PicoBuild title={`${c.lm.lesson.title}`} code={code.source} drivers={drivers} blocked={null} />}
    </>
  );
}

/**
 * "Your turn" (20.6e): build the circuit on the table with the bench, steps hidden. Check my circuit
 * decides (validator, same connections, same part values); hints one at a time, the last one can
 * lay the answer on the table. Only the card at the table has the buttons (the whiteboard is a picture).
 */
function TurnView({ p, c }: { p: YourTurnPage; c: Ctx }) {
  const tut = useApp((s) => s.tut);
  const check = useApp((s) => s.tutTurnCheck);
  const hint = useApp((s) => s.tutTurnHint);
  const answer = useApp((s) => s.tutTurnAnswer);
  const build = useTurnBench((s) => s.build);
  const turn = turnOf(c.course, tut);
  const n = p.hints.length;
  return (
    <>
      <p className="eyebrow">Your turn</p>
      <h2>
        <RichText text={p.goal} />
      </h2>
      <p className="small muted">No steps this time: build it on the table with the parts tray, then check it.</p>
      {c.compact && (
        <>
          <div className="turn-actions">
            <button type="button" className="btn small-btn primary" onClick={() => check(build)}>
              <Icon name="check" size={14} /> Check my circuit
            </button>
            {turn.hints < n && (
              <button type="button" className="btn small-btn" onClick={hint}>
                <Icon name="bulb" size={14} /> {turn.hints === 0 ? "Need a hint?" : `Another hint (${turn.hints + 1} of ${n})`}
              </button>
            )}
          </div>
          {turn.result && (
            <div className={`feedback ${turn.result.passed ? "good" : "bad"}`} role="status" aria-live="polite">
              {turn.result.passed ? (
                <p>
                  <strong>✓ That's the circuit.</strong> It's safe and joined the same way as the lesson's, wherever you put the parts.
                </p>
              ) : (
                <>
                  <p>
                    <strong>Not yet.</strong>
                  </p>
                  <ul className="small">
                    {turn.result.problems.slice(0, 4).map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {turn.passed && !turn.result?.passed && <p className="small muted">You passed this before; Next stays open.</p>}
        </>
      )}
      {turn.hints > 0 && (
        <ol className="turn-hints">
          {p.hints.slice(0, turn.hints).map((h, i) => (
            <li key={i}>
              <RichText text={h} />
            </li>
          ))}
        </ol>
      )}
      {c.compact && canShowAnswer(turn, n) && (
        <button type="button" className="link-btn" aria-pressed={turn.answer} onClick={answer}>
          {turn.answer ? "Hide the answer on the table" : "Show the answer on the table (see-through)"}
        </button>
      )}
    </>
  );
}

export function PageBody({ c, tour }: { c: Ctx; tour: React.ReactNode }) {
  const p = c.lm.lesson.pages[c.page]!;
  if (!PLAYABLE.has(p.kind))
    return (
      <>
        <h2>{pageTitle(p)}</h2>
        <p>This page needs a newer version of BreadPilot. You can skip it.</p>
      </>
    );
  switch (p.kind) {
    case "tour":
      return <>{tour}</>;
    case "read":
      return <ReadView p={p} c={c} />;
    case "meet":
      return <MeetView p={p} c={c} />;
    case "predict":
      return (
        <>
          <p className="eyebrow">Predict</p>
          <QuestionView p={p} c={c} />
        </>
      );
    case "explain":
      return (
        <>
          <p className="eyebrow">Explain</p>
          <QuestionView p={p} c={c} />
        </>
      );
    case "build":
      return <BuildView p={p} c={c} />;
    case "run":
      return <RunView p={p} c={c} />;
    case "code":
      return <CodeView key={`${c.page}`} p={p} c={c} />;
    case "real":
      return <RealView p={p} c={c} />;
    case "yourTurn":
      return <TurnView key={`${c.page}`} p={p} c={c} />;
    default:
      return null;
  }
}

/** Pages with live tools want a wider card at the table. */
export const wideCard = (p: Page | undefined) => p?.kind === "run" || p?.kind === "code" || p?.kind === "real" || p?.kind === "yourTurn";

/**
 * The answer to the learner's last click (20.4e): a part, a wire, a pin or a code line, from the
 * app's own data. Shown in the lesson card; × or a second click on the same thing closes it.
 */
export function ExplainCard({ course }: { course: CourseModel }) {
  const tut = useApp((s) => s.tut);
  const tutExplain = useApp((s) => s.tutExplain);
  const e = useMemo(() => {
    if (!tut.explain || tut.intro || tut.finished) return null;
    const page = course.lessons[tut.lesson]!.lesson.pages[tut.page];
    const codeName = page && (page.kind === "code" || page.kind === "run" || page.kind === "real") ? page.code : undefined;
    const entry = codeName ? course.lessons[tut.lesson]!.lesson.code?.[codeName] : undefined;
    const notes = page?.kind === "code" ? new Map((page.lines ?? []).map((l) => [l.line, l.text])) : undefined;
    return explain(tableBuild(course, tut), tut.explain, entry ? { source: entry.source, ...(notes ? { notes } : {}) } : undefined);
  }, [tut, course]);
  if (!e) return null;
  return (
    <div className="explain-card" role="status">
      <div className="explain-head">
        <strong>{e.title}</strong>
        <button type="button" className="icon-btn" aria-label="Close the explanation" onClick={() => tutExplain(null)}>
          <Icon name="x" size={14} />
        </button>
      </div>
      {e.lines.map((l, i) => (
        <p key={i}>
          <RichText text={l} />
        </p>
      ))}
    </div>
  );
}
