// 20.6c: the Playground's card beside the learning table: the parts tray, the tools (wire, remove,
// undo, clear), what to click next, and the check after every change, each problem with the lesson
// that teaches it. Everything done by clicking in 3D can also be typed (a hole, a pin or a rail), so
// the Playground works from the keyboard.
import { useEffect, useMemo, useState } from "react";
import { formatOhms, PICO_2_W, type Board, type GpioMode, type Issue } from "@breadpilot/circuit-core";
import { COURSES } from "../lessons/course";
import { parseTargetKey, type Target } from "../scene/targets";
import { useApp } from "../store";
import { useRun } from "../run/runStore";
import { Icon } from "../ui/Icon";
import { boardOf, check, defOf, pinRoles, RESISTOR_OHMS, trayOf } from "./playground";
import { usePlayground, type Bench } from "./playgroundStore";

const BETA_KEY = "breadpilot.playgroundBetaSeen";

/** Short names for the tray. */
const SHORT: Record<string, string> = {
  "led-5mm": "LED",
  resistor: "Resistor",
  "button-6mm": "Button",
  potentiometer: "Knob",
  "passive-buzzer": "Buzzer",
  "oled-sh1106-i2c": "Display",
  dht11: "DHT11",
};

/** Each part's picture, by its id ("wire" for the jumper wire): taken from the 3D models by tools/part-pictures. */
export const PART_PICTURES: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob("../assets/parts/*.webp", { eager: true, query: "?url", import: "default" }) as Record<string, string>).map(([path, url]) => [path.slice(path.lastIndexOf("/") + 1, -".webp".length), url]),
);

/** A card in the tray: the part's picture with its name under it. */
function TrayCard({ id, name, title, picked, onClick }: { id: string; name: string; title?: string | undefined; picked: boolean; onClick(): void }) {
  return (
    <button type="button" className="pg-card" aria-pressed={picked} title={title ?? name} onClick={onClick}>
      <span className="pg-pic">{PART_PICTURES[id] && <img src={PART_PICTURES[id]} alt="" draggable={false} />}</span>
      <span className="pg-name">{name}</span>
    </button>
  );
}

const ROLE: Partial<Record<GpioMode, string>> = { out: "output", pwm: "PWM output", in: "input", in_pullup: "input with pull-up", in_pulldown: "input with pull-down", adc: "analog input (ADC)" };
const roleText = (m: GpioMode) => ROLE[m] ?? m.replace(/^i2c(\d)_(\w+)$/, (_, bus: string, sig: string) => `I2C${bus} ${sig.toUpperCase()}`);

/** A typed place: "27g", "pin:21", "pin 21", "GP16" (or the Uno's "D2"), "RR-:30". */
export function typedTarget(text: string, board: Board = PICO_2_W): Target | null {
  const t = text.trim().replace(/^pin\s+/i, "pin:");
  const direct = parseTargetKey(t) ?? parseTargetKey(t.toLowerCase());
  if (direct) return direct;
  const rail = /^(r[lr][+-]):?(\d{1,2})$/i.exec(t);
  if (rail) return parseTargetKey(`${rail[1]!.toUpperCase()}:${rail[2]}`);
  const pin = board.pins.find((p) => p.name.toLowerCase() === t.toLowerCase());
  return pin ? { kind: "pin", phys: pin.phys } : null;
}

/** The holes and pins of an issue, to light on the board. */
function spotOf(issue: Issue, parts: { ref: string; legs: Record<string, string> }[], board: Board = PICO_2_W): string[] {
  const keys = parts.filter((p) => issue.parts?.includes(p.ref)).flatMap((p) => Object.values(p.legs));
  for (const name of issue.pins ?? []) {
    const pin = board.pins.find((p) => p.name === name);
    if (pin) keys.push(`pin:${pin.phys}`);
  }
  return keys;
}

/** The course lesson with this id: where to open it, and its title. */
function lessonOf(id: string): { course: number; lesson: number; title: string } | null {
  for (const [c, course] of COURSES.entries()) {
    const i = course.lessons.findIndex((l) => l.lesson.id === id);
    if (i >= 0) return { course: c, lesson: i, title: course.lessons[i]!.lesson.title };
  }
  return null;
}

/**
 * The bench's card. `turn`: on a lesson's "Your turn" page (20.6e): the same tray, tools and checks
 * on that page's own bench, without the Playground's beta note and code (the page checks the circuit).
 */
export function PlaygroundPanel({ bench = usePlayground, turn = false }: { bench?: Bench; turn?: boolean }) {
  const build = bench((s) => s.build);
  const tool = bench((s) => s.tool);
  const note = bench((s) => s.note);
  const past = bench((s) => s.past);
  const spot = bench((s) => s.spot);
  const codeOpen = bench((s) => s.codeOpen);
  const pg = bench.getState();
  const openLesson = useApp((s) => s.openLesson);
  const [typed, setTyped] = useState("");
  // The beta note, until the learner has read it once (kept on this computer).
  const [betaSeen, setBetaSeen] = useState(() => {
    try {
      return localStorage.getItem(BETA_KEY) === "1";
    } catch {
      return false;
    }
  });
  const hideBeta = () => {
    try {
      localStorage.setItem(BETA_KEY, "1");
    } catch {
      // No storage: hidden for this session only.
    }
    setBetaSeen(true);
  };
  // Folded to its title on small windows, so the whole board shows.
  const [folded, setFolded] = useState(false);
  // A program running on the table: the card folds so the whole board shows (unfold it any time).
  const running = useRun((s) => s.run?.area === "learn" && s.run.running);
  useEffect(() => {
    if (running) setFolded(true);
  }, [running]);
  // On a narrow stage the code card and this one would cover the whole board: opening the code folds
  // this card to its title (unfold it any time). 820 px: the stage width the cards dock at (App.tsx).
  useEffect(() => {
    if (codeOpen && (document.querySelector(".stage")?.clientWidth ?? Infinity) <= 820) setFolded(true);
  }, [codeOpen]);
  const result = useMemo(() => check(build), [build]);
  const roles = useMemo(() => pinRoles(build), [build]);
  const empty = !build.parts.length && !build.wires.length;

  // Esc puts the tool down.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && bench.getState().tool) bench.getState().drop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bench]);
  // Nothing stays lit after leaving the Playground.
  useEffect(() => () => bench.getState().setSpot([]), [bench]);

  // The Uno lies on the breadboard's right: the card goes to the left, off its sockets.
  const beside = boardOf(build).placement.kind === "beside";
  const placing = tool?.kind === "place" ? tool : null;
  const def = placing ? defOf(placing.type) : undefined;

  return (
    <section className={`playground-panel${folded ? " folded" : ""}${turn ? " turn" : ""}${beside ? " beside" : ""}`} aria-label={turn ? "Your bench" : "Playground"}>
      <div className="pg-head">
        <h2 className="pg-title">{turn ? "Your bench" : "Playground"}</h2>
        {!turn && (
          <span className="beta-badge" title="The Playground is new and still being tested">
            Beta
          </span>
        )}
        {folded && (
          <span className={`small pg-count${result.errors ? " bad" : ""}`}>
            {empty ? "empty board" : result.errors ? `${result.errors} unsafe` : result.warnings ? `${result.warnings} to fix` : "no problems"}
          </span>
        )}
        <button type="button" className="icon-btn" aria-expanded={!folded} aria-label={folded ? "Show the Playground card" : "Fold the Playground card"} onClick={() => setFolded(!folded)}>
          <Icon name={folded ? "chevron-down" : "chevron-up"} />
        </button>
      </div>
      {folded ? (
        note && (
          <p className={`small pg-note${note.ok ? "" : " bad"}`} role="status" aria-live="polite">
            {note.text}
          </p>
        )
      ) : (
        <>
          <p className="small muted">{turn ? "Build the lesson's circuit here, without the steps. Then press Check my circuit on the lesson card." : "Build a circuit by hand. It's checked after every change; nothing runs until it's safe."}</p>
          {!turn && !betaSeen && (
            <div className="pg-beta" role="note">
              <p className="small">
                <strong>Beta:</strong> the Playground is new. Its checks use the same rules as the rest of BreadPilot, but "no problems" doesn't prove a circuit is right. Compare it with the lesson before you build it on a real board.
              </p>
              <button type="button" className="link-btn" onClick={hideBeta}>
                Got it
              </button>
            </div>
          )}

          <div className={`pg-tray${trayOf(build).length === 4 ? " five" : ""}`} role="group" aria-label="Parts">
            {trayOf(build).map((type) => (
              <TrayCard key={type} id={type} name={SHORT[type] ?? defOf(type)?.name ?? type} title={defOf(type)?.name} picked={placing?.type === type} onClick={() => (placing?.type === type ? pg.drop() : pg.pickPart(type))} />
            ))}
            <TrayCard id="wire" name="Wire" title="Jumper wire" picked={tool?.kind === "wire"} onClick={() => (tool?.kind === "wire" ? pg.drop() : pg.pickWire())} />
          </div>

          {placing && def?.props && (
            <div className="pg-props">
              {placing.type === "led-5mm" && (
                <label className="small">
                  Colour{" "}
                  <select value={String(placing.props.color)} onChange={(e) => pg.setProp("color", e.target.value)}>
                    {(def.props.color?.enum ?? []).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {placing.type === "resistor" && (
                <label className="small">
                  Value{" "}
                  <select value={String(placing.props.ohms)} onChange={(e) => pg.setProp("ohms", Number(e.target.value))}>
                    {RESISTOR_OHMS.map((o) => (
                      <option key={o} value={o}>
                        {formatOhms(o)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

          <div className="pg-tools" role="group" aria-label="Tools">
            <button type="button" className="btn small-btn" aria-pressed={tool?.kind === "remove"} disabled={empty} onClick={() => (tool?.kind === "remove" ? pg.drop() : pg.pickRemove())}>
              Remove
            </button>
            <button type="button" className="btn small-btn" disabled={!past.length} onClick={pg.undo}>
              <Icon name="reset" size={14} /> Undo
            </button>
            <button type="button" className="btn small-btn" disabled={empty} onClick={pg.clear}>
              Clear
            </button>
            {!turn && (
              <button type="button" className="btn small-btn" aria-pressed={codeOpen} disabled={empty} title="Write the program for this circuit and run it on the board" onClick={() => pg.setCodeOpen(!codeOpen)}>
                <Icon name="code" size={14} /> Code
              </button>
            )}
          </div>

          <p className={`small pg-note${note && !note.ok ? " bad" : ""}`} role="status" aria-live="polite">
            {note?.text ?? (tool ? "" : "Pick a part, then click a hole on the board. Esc puts the tool down.")}
          </p>

          {tool && (
            <form
              className="pg-typed"
              onSubmit={(e) => {
                e.preventDefault();
                const t = typedTarget(typed, boardOf(build));
                const io = boardOf(build).gpioNaming === "arduino" ? "D2" : "pin:21 or GP16";
                if (!t) return bench.setState({ note: { ok: false, text: `"${typed}" isn't a hole (27g), a pin (${io}) or a rail (RR-:30).` } });
                pg.click(t);
                setTyped("");
              }}
            >
              <label className="small">
                Or type where: <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={boardOf(build).gpioNaming === "arduino" ? "27g, D2, RR-:30" : "27g, GP16, RR-:30"} aria-label="Hole, pin or rail to click" size={14} />
              </label>
              <button type="submit" className="btn small-btn">
                Click it
              </button>
            </form>
          )}

          <h3 className="pg-sub">Check</h3>
          {empty ? (
            <p className="small muted">Nothing on the board yet.</p>
          ) : result.findings.length === 0 ? (
            <p className="small pg-ok">
              <Icon name="check" size={14} /> No problems: every rule the checker knows is met.
            </p>
          ) : (
            <ul className="pg-findings">
              {result.findings.map(({ issue, lesson }) => {
                const keys = spotOf(issue, build.parts, boardOf(build));
                const shown = keys.length > 0 && keys.every((k) => spot.includes(k)) && spot.length === keys.length;
                const where = lesson ? lessonOf(lesson) : null;
                return (
                  <li key={`${issue.code}|${issue.message}`} className={issue.severity}>
                    <span className="pg-sev">{issue.severity === "error" ? "Unsafe" : "Won't work yet"}</span> {issue.message}
                    {issue.when ? <span className="muted"> ({issue.when})</span> : null}
                    <span className="pg-actions">
                      {keys.length > 0 && (
                        <button type="button" className="link-btn" aria-pressed={shown} onClick={() => pg.setSpot(shown ? [] : keys)}>
                          {shown ? "Hide on the board" : "Show on the board"}
                        </button>
                      )}
                      {where && (
                        <button type="button" className="link-btn" onClick={() => openLesson(where.course, where.lesson)}>
                          Learn why: {where.title}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}

          {roles.length > 0 && (
            <>
              <h3 className="pg-sub">Pins in use</h3>
              <ul className="small pg-pins">
                {roles.map((r) => (
                  <li key={r.gpio}>
                    <strong>{r.gpio}</strong> {roleText(r.mode)}: {r.why}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
