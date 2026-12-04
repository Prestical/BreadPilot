// The courses the app plays (M20 20.4b). Built in: data/lessons/course-1, read strictly at start
// (packages/lessons; the linter checks it in the tests). The course's files are kept out of the
// repository and ship inside the app only (user, 03/12/2026); a checkout without them (CI, a fresh
// clone) plays the example course instead (apps/web/test/fixtures/example-course: one page of every
// kind). A build with VITE_EXAMPLE_COURSE=1 carries the example course next to course 1, for checking
// the player.
import type { Build } from "@breadpilot/circuit-core";
import { circuitBuild, parseCourse, parseLesson, type Course, type Lesson } from "@breadpilot/lessons";

/** Set by vite.config.ts at build time; undefined in the unit tests (then the files decide). */
declare const __HAS_COURSE_1__: boolean | undefined;

export interface CourseModel {
  course: Course;
  lessons: LessonModel[];
  /** Image file name → URL (only the images that exist). */
  images: Record<string, string>;
}

export interface LessonModel {
  lesson: Lesson;
  /** The lesson's circuits as builds (all pass the validator, or fail as marked: the linter's job). */
  builds: Record<string, Build>;
}

const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** A course from its files: path → parsed JSON, and image path → URL. */
export function courseFrom(json: Record<string, unknown>, images: Record<string, string> = {}): CourseModel {
  const byName = new Map(Object.entries(json).map(([p, v]) => [fileName(p), v]));
  const course = parseCourse(byName.get("course.json"));
  const lessons = course.lessons.map((id) => {
    const name = `${id}.lesson.json`;
    if (!byName.has(name)) throw new Error(`${course.id}: ${name} is missing`);
    const lesson = parseLesson(byName.get(name), name);
    const builds: Record<string, Build> = {};
    for (const [n, c] of Object.entries(lesson.circuits ?? {})) {
      const b = circuitBuild(c, course.board).build;
      if (b) builds[n] = b;
    }
    return { lesson, builds };
  });
  return { course, lessons, images: Object.fromEntries(Object.entries(images).map(([p, url]) => [fileName(p), url])) };
}

const course1Files = import.meta.glob("../../../../data/lessons/course-1/*.json", { eager: true, import: "default" });
const course1Images = import.meta.glob("../../../../data/lessons/course-1/images/*.{png,jpg,jpeg,webp,svg}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
const exampleFiles = import.meta.glob("../../test/fixtures/example-course/*.json", { eager: true, import: "default" });

/** Whether course 1's files are here. A constant in builds, so the unused course is left out. */
export const HAS_COURSE_1 = typeof __HAS_COURSE_1__ === "boolean" ? __HAS_COURSE_1__ : Object.keys(course1Files).some((p) => p.endsWith("/course.json"));

function courses(): CourseModel[] {
  if (!HAS_COURSE_1) return [courseFrom(exampleFiles)];
  const list = [courseFrom(course1Files, course1Images)];
  if (import.meta.env.VITE_EXAMPLE_COURSE === "1") list.push(courseFrom(exampleFiles));
  return list;
}

export const COURSES: CourseModel[] = courses();
