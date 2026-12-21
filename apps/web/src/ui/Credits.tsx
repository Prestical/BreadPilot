// Settings → Credits: the people and projects BreadPilot builds on, and every licence text in full.
import { useEffect, useState } from "react";
import { COURSES } from "../lessons/course";
import { CREDITS, SOURCES_URL, type Credit } from "./creditList";

interface LicenceText {
  title: string;
  text: string;
}

function CreditList({ title, items }: { title: string; items: Credit[] }) {
  return (
    <section className="settings-section">
      <h3>{title}</h3>
      <ul className="credit-list">
        {items.map((c) => (
          <li key={c.url + c.name}>
            <a href={c.url} target="_blank" rel="noreferrer">
              {c.name}
            </a>
            <span className="muted small">{c.by}</span>
            <span className="credit-licence small">{c.licence}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Credits() {
  const [texts, setTexts] = useState<LicenceText[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    fetch("/licenses.json")
      .then((r) => (r.ok ? (r.json() as Promise<LicenceText[]>) : Promise.reject(new Error(String(r.status)))))
      .then((t) => on && setTexts(t))
      .catch(() => on && setFailed(true));
    return () => {
      on = false;
    };
  }, []);
  // The open works the courses' facts were checked with.
  // A work both courses name is listed once.
  const books = [...new Map(COURSES.flatMap((c) => c.course.credits ?? []).map((b) => [b.url, b])).values()];
  return (
    <>
      {CREDITS.map((g) => (
        <CreditList key={g.title} {...g} />
      ))}
      {books.length > 0 && <CreditList title="Lessons: facts checked with" items={books.map((b) => ({ name: b.title, by: b.by, licence: b.licence, url: b.url }))} />}
      <section className="settings-section">
        <h3>Licenses</h3>
        <p className="muted small">
          The source code of the Arduino compiler is attached to each{" "}
          <a href={SOURCES_URL} target="_blank" rel="noreferrer">
            release
          </a>
          .
        </p>
        {failed && <p className="muted small">The license texts come with the built app; this copy doesn't have them.</p>}
        {texts?.map((t) => (
          <details key={t.title} className="settings-more">
            <summary>{t.title}</summary>
            <pre className="licence-text" tabIndex={0}>
              {t.text}
            </pre>
          </details>
        ))}
      </section>
      <p className="muted small">BreadPilot is not affiliated with or endorsed by any of these projects, Raspberry Pi Ltd, the Raspberry Pi Foundation, Arduino or SparkFun.</p>
    </>
  );
}
