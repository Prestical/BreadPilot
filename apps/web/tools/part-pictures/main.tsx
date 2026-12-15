// Developer page: takes the pictures of the Playground's parts tray (src/assets/parts) from the app's own 3D
// models. With the dev server running, open /tools/part-pictures/: each part is drawn alone on a transparent
// background, framed by its own size, and listed with a link to save it as <part id>.png. Save them as 320 px wide
// WebP in src/assets/parts. Not linked from the app and not in its build.
import { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Box3, Mesh, Vector3, type Group, type Object3D, type PerspectiveCamera } from "three";
import { layoutProject, PICO_2_W, resolveBuild } from "@breadpilot/circuit-core";
import { COURSE_PARTS } from "../../src/playground/playground";
import type { Vec3 } from "../../src/scene/coords";
import { Jumper } from "../../src/scene/Jumper";
import { PartView } from "../../src/scene/Parts";
import { StudioLights } from "../../src/scene/Studio";

const SIZE = { width: 640, height: 480 };

/** From where each part is seen (the rest: from the front right, a little above). */
const FROM: Record<string, Vec3> = {
  "led-5mm": [1, 0.42, 0.35],
  resistor: [-0.75, 0.8, 0.28],
  "button-6mm": [0.9, 0.95, 0.75],
  potentiometer: [1, 0.75, 0.6],
  "passive-buzzer": [-1, 0.45, 0.55],
  "oled-sh1106-i2c": [-0.5, 1, 0.12],
  dht11: [-1, 0.4, 0.6],
  wire: [0.25, 0.5, 1],
};

/** The layout engine's name for each part. */
const KIND: Record<string, string> = { "led-5mm": "led", resistor: "led", "button-6mm": "button", potentiometer: "pot", "passive-buzzer": "buzzer", "oled-sh1106-i2c": "oled", dht11: "dht11" };

/** A few pixels of text, so the screen looks like a screen. */
function hello(): Uint8Array {
  const c = Object.assign(document.createElement("canvas"), { width: 128, height: 64 }).getContext("2d")!;
  c.fillStyle = "#fff";
  c.font = "bold 30px Menlo, monospace";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillText("Hi!", 64, 34);
  const d = c.getImageData(0, 0, 128, 64).data;
  return Uint8Array.from({ length: 128 * 64 }, (_, i) => (d[i * 4 + 3]! > 120 ? 1 : 0));
}

function Subject({ id }: { id: string }) {
  const part = useMemo(() => {
    if (id === "wire") return null;
    // The resistor comes with an LED in the layouts.
    const kind = KIND[id];
    if (!kind) throw new Error(`no layout kind for ${id}`);
    const parts = resolveBuild(layoutProject([{ kind, ...(id === "resistor" ? { props: { ohms: 330 } } : {}) }], PICO_2_W).build).resolved!.parts;
    return parts.find((p) => p.def.id === id)!;
  }, [id]);
  const pixels = useMemo(() => (id.startsWith("oled") ? hello() : undefined), [id]);
  if (!part) return <Jumper from={[-13, 0, 0]} to={[13, 0, 0]} color="green" state="done" lift={13} />;
  return <PartView part={part} state="done" {...(pixels ? { pixels } : {})} onHover={() => {}} />;
}

/** The size of what is really drawn (a dark LED's hidden glow isn't). */
function boundsOf(root: Object3D): Box3 {
  const box = new Box3();
  root.updateWorldMatrix(true, true);
  root.traverseVisible((o) => {
    if (o instanceof Mesh && o.geometry) box.expandByObject(o);
  });
  return box;
}

function Shot({ id, done }: { id: string; done(url: string): void }) {
  const group = useRef<Group>(null);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const gl = useThree((s) => s.gl);
  const frames = useRef(0);
  useFrame(() => {
    frames.current++;
    if (frames.current === 8 && group.current) {
      const box = boundsOf(group.current);
      const mid = box.getCenter(new Vector3());
      const dir = new Vector3(...(FROM[id] ?? [1, 0.7, 0.8])).normalize();
      camera.position.copy(mid).addScaledVector(dir, 200);
      camera.lookAt(mid);
      camera.updateMatrixWorld();
      // Zoom so the part's corners fill the picture, with a small margin.
      const v = new Vector3();
      let most = 0;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        v.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        const t = Math.tan((camera.fov * Math.PI) / 360) * -v.z;
        most = Math.max(most, Math.abs(v.y) / t, Math.abs(v.x) / (t * camera.aspect));
      }
      camera.zoom = 0.97 / most;
      camera.near = 10;
      camera.updateProjectionMatrix();
    }
    if (frames.current === 24) requestAnimationFrame(() => done(gl.domElement.toDataURL("image/png")));
  });
  return (
    <>
      <StudioLights dark={false} />
      <group ref={group}>
        <Subject id={id} />
      </group>
    </>
  );
}

function App() {
  const ids = [...COURSE_PARTS, "wire"];
  const [shots, setShots] = useState<Record<string, string>>({});
  const next = ids.find((id) => !shots[id]);
  useEffect(() => {
    document.title = next ? `taking ${next}` : "done";
  }, [next]);
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 12 }}>
      {ids.filter((id) => shots[id]).map((id) => (
        <a key={id} href={shots[id]} download={`${id}.png`} data-part={id}>
          <img src={shots[id]} alt={id} width={320} height={240} />
        </a>
      ))}
      {next && (
        <Canvas key={next} gl={{ preserveDrawingBuffer: true, antialias: true, alpha: true }} dpr={2} camera={{ fov: 20 }} style={{ width: SIZE.width, height: SIZE.height }}>
          <Shot id={next} done={(url) => setShots((s) => ({ ...s, [next]: url }))} />
        </Canvas>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
