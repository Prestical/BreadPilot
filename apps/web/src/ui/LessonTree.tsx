// M20 (user, 03/12/2026): "a tree graph to choose a course and lecture". Every course is a root,
// its lessons hang from it as branches, each with its state (done, started, not started) from the
// progress saved on this computer. Picking a lesson opens its start screen in Learn, so any lesson
// can be reached directly; nothing has to be played first.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useBoardChoice } from "../boardChoice";
import { COURSES } from "../lessons/course";
import { courseProgress, useApp } from "../store";
import { lessonNumber, lessonState, type LessonState } from "../tutorial/player";
import { Icon } from "./Icon";

const STATE_TEXT: Record<LessonState, string> = { done: "Done", started: "Started", new: "Not started" };

export function LessonTree() {
  const open = useApp((s) => s.lessonsOpen);
  const setOpen = useApp((s) => s.setLessonsOpen);
  const openLesson = useApp((s) => s.openLesson);
  const tut = useApp((s) => s.tut);
  const ref = useRef<HTMLDialogElement>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Only the courses of the board picked in the room (owner, 21/12/2026: no Uno lessons while on the Pico, and back).
  const board = useBoardChoice((s) => s.board);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  // The open course's progress is the live one; the others' as saved.
  const progress = useMemo(() => (open ? COURSES.map((_, i) => (i === tut.course ? { completed: tut.completed, answers: tut.answers, lesson: tut.lesson, page: tut.page } : courseProgress(i))) : []), [open, tut]);

  return (
    <dialog ref={ref} className="settings lessons-dialog" aria-labelledby="lessons-title" onClose={() => setOpen(false)}>
      <header className="settings-head">
        <h2 id="lessons-title">Lessons</h2>
        <button type="button" className="icon-btn" aria-label="Close the lessons" onClick={() => setOpen(false)}>
          <Icon name="x" />
        </button>
      </header>
      <div className="settings-body">
        <p className="muted small">Pick any lesson. Your progress is saved on this computer.</p>
        {open && !COURSES.some((c) => c.course.board === board) && <p>No course for this board yet.</p>}
        {open && (
          <ul className="lesson-tree">
            {COURSES.map((c, ci) => {
              if (c.course.board !== board) return null;
              const p = progress[ci]!;
              const done = c.lessons.filter((l, li) => lessonState(l, li, p) === "done").length;
              const shut = !!collapsed[c.course.id];
              const branchId = `tree-${c.course.id}`;
              return (
                <li key={c.course.id} className="tree-course">
                  <button type="button" className="tree-node tree-root" aria-expanded={!shut} aria-controls={branchId} onClick={() => setCollapsed({ ...collapsed, [c.course.id]: !shut })}>
                    <span className="tree-icon" aria-hidden="true">
                      <Icon name="book" />
                    </span>
                    <span className="tree-text">
                      <strong>{c.course.title}</strong>
                      <span className="small muted">{c.course.summary}</span>
                    </span>
                    <span className="tree-count small">
                      {done} of {c.lessons.length} done
                    </span>
                  </button>
                  {!shut && (
                    <ol id={branchId} className="tree-branches">
                      {c.lessons.map((l, li) => {
                        const st = lessonState(c.lessons[li]!, li, p);
                        const here = ci === tut.course && li === tut.lesson;
                        return (
                          <li key={l.lesson.id} className={`tree-leaf ${st}${here ? " here" : ""}`}>
                            <button type="button" className="tree-node" aria-current={here ? "true" : undefined} onClick={() => openLesson(ci, li)}>
                              <span className="tree-num" aria-hidden="true">
                                {st === "done" ? <Icon name="check" size={14} /> : lessonNumber(l, li)}
                              </span>
                              <span className="tree-text">
                                <strong>
                                  Lesson {lessonNumber(l, li)}: {l.lesson.title}
                                </strong>
                                <span className="small muted">
                                  {l.lesson.summary} · about {l.lesson.minutes} min
                                </span>
                              </span>
                              <span className={`tree-state small ${st}`}>{here && st !== "done" ? "Open now" : STATE_TEXT[st]}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                  {!shut && c.course.credits && (
                    <p className="tree-credits small muted">
                      Facts checked with:{" "}
                      {c.course.credits.map((x, i) => (
                        <Fragment key={x.url}>
                          {i > 0 && "; "}
                          <a href={x.url} target="_blank" rel="noreferrer">
                            {x.title}
                          </a>
                          , {x.by} ({x.licence})
                        </Fragment>
                      ))}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}
