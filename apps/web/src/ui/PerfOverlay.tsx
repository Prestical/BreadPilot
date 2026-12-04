// M20 20.2a: the performance overlay (Settings → General → "Show performance numbers"): live frame
// times, renderer counts and memory (page, 3D scene estimate, engine and every BreadPilot process
// in the desktop app), and the performance check with a report to copy. Everything stays local.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../store";
import { APP_VERSION } from "../version";
import { formatPerfReport, runPerfCheck, type AppMemory, type CheckView } from "../perf/check";
import { setShowPerf, usePerfCheckRequests } from "../perf/perfSetting";
import { QUALITY_LABEL, qualityChoice } from "../perf/quality";
import type { PerfSample } from "../scene/PerfProbe";

interface MemoryReply {
  engine: { rssMB: number };
  processes: { totalMB: number; byRole: Record<string, { count: number; memoryMB: number; cpuPercent: number }> } | null;
}

async function appMemory(): Promise<AppMemory | null> {
  try {
    const res = await fetch("/api/debug/memory", { credentials: "same-origin" });
    if (!res.ok) return null;
    const m = (await res.json()) as MemoryReply;
    return { engineMB: m.engine.rssMB, processes: m.processes };
  } catch {
    return null;
  }
}

const ROLE_NAMES: Record<string, string> = { window: "Window", graphics: "Graphics", engine: "Engine", main: "Main", other: "Other" };

const go = (v: CheckView) => {
  const s = useApp.getState();
  if (v === "build") s.setMode("build");
  else {
    s.setMode("learn");
    s.setLearnView(v === "learn-board" ? "board" : "table");
  }
};

export function PerfOverlay() {
  const [live, setLive] = useState<PerfSample | null>(null);
  const [mem, setMem] = useState<AppMemory | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const requests = usePerfCheckRequests();
  // While the check runs, the live readout leaves the probe alone (it would reset the check's numbers).
  const checking = useRef(false);

  // Live numbers twice a second. The app's memory every 5 s, and only while the 3D view is at rest
  // and no check runs: Electron's main process answers it by listing every process, which blocks the
  // process that puts frames on screen for a moment, a visible stutter if the camera is moving (the
  // user's Mac: ~100 ms frames at the end of moves, every 2 s with the old poll).
  const resting = useRef(true);
  useEffect(() => {
    const a = setInterval(() => {
      const p = window.__bpPerf;
      if (!p || checking.current) return;
      const sample = p.sample();
      resting.current = sample.redrawsPerSecond === 0;
      setLive(sample);
      p.reset();
    }, 500);
    const tick = () => {
      if (checking.current || !resting.current) return;
      void appMemory().then(setMem);
    };
    tick();
    const b = setInterval(tick, 5000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, []);

  const run = async () => {
    if (checking.current || !window.__bpPerf) return;
    checking.current = true;
    setReport(null);
    const p = window.__bpPerf;
    const result = await runPerfCheck(
      { go, wait: (ms) => new Promise((r) => setTimeout(r, ms)), sample: () => p.sample(), reset: () => p.reset(), memory: appMemory },
      (step) => setRunning(step),
    );
    setRunning(null);
    checking.current = false;
    setReport(formatPerfReport(result, { app: APP_VERSION, screen: `${innerWidth}x${innerHeight} @${devicePixelRatio}x`, quality: QUALITY_LABEL[qualityChoice()].name }));
  };

  // "Run performance check" from Settings.
  useEffect(() => {
    if (requests > 0) void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests]);

  const fps = live && live.frameMs.p50 > 0 ? Math.round(1000 / live.frameMs.p50) : 0;
  return (
    <aside className="perf-overlay" aria-label="Performance numbers">
      <div className="perf-head">
        <strong>Performance</strong>
        <button type="button" className="link-btn" onClick={() => setShowPerf(false)}>
          Hide
        </button>
      </div>
      {live ? (
        <dl>
          <dt>Frames</dt>
          <dd>
            {live.redrawsPerSecond === 0 ? "0 redraws (nothing changing)" : `${live.redrawsPerSecond} redraws/s · ${live.frameMs.p50} ms (p95 ${live.frameMs.p95}, max ${live.frameMs.max})`}
          </dd>
          <dt>Drawing</dt>
          <dd>
            {live.calls} draw calls · {live.triangles.toLocaleString()} triangles · {live.programs} shaders
          </dd>
          <dt>3D memory</dt>
          <dd>
            ~{live.memory.gpu.totalMB} MB (textures {live.memory.gpu.texturesMB}, shapes {live.memory.gpu.geometryMB}, shadows {live.memory.gpu.shadowMB})
          </dd>
          <dt>Page</dt>
          <dd>{live.memory.jsHeapMB === null ? "n/a" : `${live.memory.jsHeapMB} MB JavaScript`}</dd>
          <dt>App</dt>
          <dd>
            {mem?.processes ? (
              <>
                {mem.processes.totalMB} MB in all
                <span className="perf-roles">
                  {Object.entries(mem.processes.byRole)
                    .filter(([, v]) => v.memoryMB > 0)
                    .map(([k, v]) => `${ROLE_NAMES[k] ?? k} ${v.memoryMB}`)
                    .join(" · ")}
                </span>
              </>
            ) : mem ? (
              `Engine ${mem.engineMB} MB`
            ) : (
              "n/a"
            )}
          </dd>
        </dl>
      ) : (
        <p className="muted small">Waiting for the 3D view…</p>
      )}
      <div className="perf-actions">
        <button type="button" className="btn small-btn" disabled={!!running} onClick={() => void run()}>
          {running ? `Checking: ${running}` : "Run check"}
        </button>
        {report && (
          <button type="button" className="btn small-btn" onClick={() => void navigator.clipboard?.writeText(report)}>
            Copy report
          </button>
        )}
      </div>
      {report && <pre className="perf-report">{report}</pre>}
    </aside>
  );
}
