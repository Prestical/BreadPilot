// The lesson player's panel (M20 20.4b): the lesson's start screen (goals, the course's lessons),
// its pages with Back / Next, and its end screen. Full on the whiteboard (page list + page), or
// `compact`: only the current page, as the card beside the learning table.
import { useId, useMemo } from "react";
import { useApp } from "../store";
import { COURSES } from "../lessons/course";
import { BOARD_CHOICES, useBoardChoice } from "../boardChoice";
import { Icon } from "../ui/Icon";
import { answerKey, canAdvance, circuitOf, lessonDone, lessonNumber, stepCount } from "./player";
import { ExplainCard, PageBody, pageTitle } from "./pages";
import { resumePage } from "./playerState";
import { RichText, TextScopeContext, type TextScope } from "./RichText";

/**
 * M22 U9c: Learn follows the board picked on the table. A board without a course yet (the Arduino Uno R3)
 * gets a note instead of lessons written for another board.
 */
export function LessonPanel({ compact = false }: { compact?: boolean }) {
  const board = useBoardChoice((s) => s.board);
  const setBoard = useBoardChoice((s) => s.setBoard);
  const setMode = useApp((s) => s.setMode);
  if (COURSES.some((c) => c.course.board === board)) return <CoursePanel compact={compact} />;
  const name = BOARD_CHOICES.find((b) => b.id === board)?.name ?? board;
  return (
    <div className="panel">
      <section className="step-card" aria-label="Lessons">
        <h2>No course for the {name} yet</h2>
        <p>The lessons here are written for the Raspberry Pi Pico 2 W. With the {name} you can use the Playground and Build.</p>
        <p>
          <button type="button" className="btn primary" onClick={() => setMode("playground")}>
            Open the Playground
          </button>{" "}
          <button type="button" className="btn" onClick={() => setBoard(BOARD_CHOICES[0].id)}>
            Use the Pico for the lessons
          </button>
        </p>
      </section>
    </div>
  );
}

function CoursePanel({ compact = false }: { compact?: boolean }) {
  // Two copies can be on the page (the whiteboard's and the card beside the table): own ids.
  const titleId = useId();
  const tut = useApp((s) => s.tut);
  const tutNext = useApp((s) => s.tutNext);
  const tutBack = useApp((s) => s.tutBack);
  const tutGo = useApp((s) => s.tutGo);
  const tutLesson = useApp((s) => s.tutLesson);
  const tutStart = useApp((s) => s.tutStart);
  const setMode = useApp((s) => s.setMode);
  const course = COURSES[tut.course]!;
  const lm = course.lessons[tut.lesson]!;
  const { lesson } = lm;
  const page = tut.intro ? undefined : lesson.pages[tut.page];

  const scope = useMemo<TextScope>(
    () => ({ board: course.course.board, glossary: course.course.glossary ?? {}, circuits: lm.builds, ...(page && circuitOf(lm, page) ? { circuit: circuitOf(lm, page)! } : Object.keys(lm.builds).length === 1 ? { circuit: Object.keys(lm.builds)[0]! } : {}) }),
    [course, lm, page],
  );
  // Tour pages and the start/end screens are labelled by their heading; other pages by name (a
  // hidden heading would still be painted onto the whiteboard).
  const label = page && page.kind !== "tour" ? { "aria-label": `${lesson.title}: ${pageTitle(page)}` } : { "aria-labelledby": titleId };
  const wrap = (body: React.ReactNode, wide = false) =>
    compact ? (
      <section className={`step-pop lesson-pop${wide ? " wide" : ""}`} aria-live="polite" {...label}>
        {body}
      </section>
    ) : (
      body
    );
  const lessonLabel = `Lesson ${lessonNumber(lm, tut.lesson)}`;

  // ----- Start screen: what the lesson is and what you'll be able to do after it -----
  if (tut.intro) {
    const resume = resumePage(course, tut);
    const body = (
      <TextScopeContext.Provider value={scope}>
        <p className="eyebrow">
          {course.course.title} · {lessonLabel}
        </p>
        <h2 id={titleId}>{lesson.title}</h2>
        <p>
          <RichText text={lesson.summary} /> <span className="muted small">About {lesson.minutes} minutes.</span>
        </p>
        <Goals explain={lesson.goals.explain} doIt={lesson.goals.do} />
        <div className="row">
          {resume > 0 && (
            <button type="button" onClick={() => tutStart(0)}>
              From the start
            </button>
          )}
          <button type="button" className="primary" onClick={() => tutStart(resume)}>
            {resume > 0 ? `Continue at page ${resume + 1} →` : "Start →"}
          </button>
        </div>
      </TextScopeContext.Provider>
    );
    if (compact) return wrap(body);
    return (
      <div className="panel">
        <LessonList />
        <section className="step-card" aria-labelledby={titleId}>
          {body}
        </section>
      </div>
    );
  }

  // ----- End screen -----
  if (tut.finished) {
    const nextLesson = tut.lesson + 1 < course.lessons.length ? tut.lesson + 1 : null;
    const body = (
      <>
        <p className="eyebrow">{lessonLabel} · done</p>
        <h2 id={titleId}>{lesson.title}: done</h2>
        <Goals explain={lesson.goals.explain} doIt={lesson.goals.do} done />
        <div className="row">
          <button type="button" onClick={() => tutLesson(tut.lesson)}>
            Go over it again
          </button>
          {nextLesson !== null ? (
            <button type="button" className="primary" onClick={() => tutLesson(nextLesson)}>
              Next lesson →
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => useApp.getState().enterBuild()}>
              Build a project →
            </button>
          )}
        </div>
      </>
    );
    if (compact) return wrap(body);
    return (
      <div className="panel">
        <LessonList />
        <section className="step-card" aria-labelledby={titleId}>
          {body}
        </section>
      </div>
    );
  }

  // ----- A page -----
  const p = page!;
  const steps = stepCount(lm, p);
  const open = canAdvance(lm, tut.page, tut.step, tut.passed, tut.answers, tut.turns);
  const isLast = tut.page === lesson.pages.length - 1 && tut.step === steps - 1;
  const tourStep = p.kind === "tour" ? p.steps[tut.step]! : undefined;

  const tour = tourStep && p.kind === "tour" && (
    <>
      <h2 id={titleId}>{p.title}</h2>
      <p>{tourStep.text}</p>
      {tourStep.expect.type !== "next" && !tut.passed && !tut.feedback && (
        <p className="task">
          <Icon name="pointer" /> {tourStep.expect.type === "wire" ? "Click two holes in the 3D view to place a wire." : "Click in the 3D view."}
        </p>
      )}
      {tut.feedback && (
        <div className={`feedback ${tut.passed ? "good" : tut.attempt?.blocked ? "bad" : "info"}`} role="status">
          {tut.feedback.issue && tut.attempt?.blocked && (
            <p>
              <strong>{tut.feedback.issue.code}:</strong> {tut.feedback.issue.message}
            </p>
          )}
          <p>{tut.feedback.message}</p>
          {tut.attempt && <code className="dsl">{tut.attempt.dsl}</code>}
        </div>
      )}
    </>
  );

  const body = (
    <TextScopeContext.Provider value={scope}>
      <p className="eyebrow">
        {/* A lesson of tour pages only (Lesson 0) counts chapters, like the tutorial did. */}
        {lesson.pages.every((x) => x.kind === "tour") ? `Chapter ${tut.page + 1}` : `Page ${tut.page + 1} of ${lesson.pages.length}`}
        {steps > 1 ? ` · step ${tut.step + 1} of ${steps}` : ""}
      </p>
      <PageBody c={{ course, lm, page: tut.page, step: tut.step, compact }} tour={tour} />
      <ExplainCard course={course} />
      {/* On a your-turn page a click on the table builds, it doesn't explain. */}
      {!tut.explain && compact && p.kind !== "yourTurn" && <p className="explain-hint small muted">Click a part, a wire or a pin to see why it's there.</p>}
      <div className="row">
        <button type="button" onClick={tutBack} title="Back (← key)">
          ← Back
        </button>
        <button type="button" className="primary" onClick={tutNext} disabled={!open} title="Next (→ key)">
          {isLast ? "Finish" : "Next →"}
        </button>
      </div>
    </TextScopeContext.Provider>
  );

  if (compact) return wrap(body, p.kind === "run" || p.kind === "code" || p.kind === "real");
  return (
    <div className="panel">
      <nav aria-label="Lesson pages">
        <p className="eyebrow">{lessonLabel}</p>
        <ol className="chapters">
          {lesson.pages.map((pg, i) => {
            const done = tut.completed.includes(answerKey(lm, i));
            return (
              <li key={i}>
                <button type="button" className={i === tut.page ? "current" : done ? "done" : ""} aria-current={i === tut.page ? "step" : undefined} onClick={() => tutGo(i)} title={pg.kind === "tour" ? pg.summary : undefined}>
                  <span className="num">{done && i !== tut.page ? "✓" : i + 1}</span>
                  {pageTitle(pg)}
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <section className="step-card" aria-live="polite" {...label}>
        {body}
      </section>
    </div>
  );
}

function Goals({ explain, doIt, done = false }: { explain: string[]; doIt: string[]; done?: boolean }) {
  return (
    <div className="lesson-goals">
      {explain.length > 0 && (
        <>
          <p className="small muted">{done ? "You can now explain:" : "After this lesson you can explain:"}</p>
          <ul className="lesson-points">
            {explain.map((g, i) => (
              <li key={i}>
                <span className="bullet" aria-hidden="true">•</span>
                <span>
                  <RichText text={g} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {doIt.length > 0 && (
        <>
          <p className="small muted">And do:</p>
          <ul className="lesson-points">
            {doIt.map((g, i) => (
              <li key={i}>
                <span className="bullet" aria-hidden="true">•</span>
                <span>
                  <RichText text={g} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The course's lessons, with the ones finished ticked. */
function LessonList() {
  const tut = useApp((s) => s.tut);
  const tutLesson = useApp((s) => s.tutLesson);
  const tutCourse = useApp((s) => s.tutCourse);
  const course = COURSES[tut.course]!;
  // Only the picked board's courses (the Lessons list shows all of them).
  const mine = COURSES.map((c, i) => ({ c, i })).filter(({ c }) => c.course.board === course.course.board);
  return (
    <nav aria-label="Lessons">
      {mine.length > 1 ? (
        <div className="row course-pick" role="group" aria-label="Course">
          {mine.map(({ c, i }) => (
            <button key={c.course.id} type="button" aria-pressed={i === tut.course} onClick={() => tutCourse(i)}>
              {c.course.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="eyebrow">{course.course.title}</p>
      )}
      <ol className="chapters">
        {course.lessons.map((l, i) => {
          const done = lessonDone(l, tut.completed);
          return (
            <li key={l.lesson.id}>
              <button type="button" className={i === tut.lesson ? "current" : done ? "done" : ""} aria-current={i === tut.lesson ? "step" : undefined} onClick={() => tutLesson(i)} title={l.lesson.summary}>
                <span className="num">{done && i !== tut.lesson ? "✓" : lessonNumber(l, i)}</span>
                {l.lesson.title}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
