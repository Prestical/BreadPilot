// The Pico 2 W's printed artwork: decorative traces only. Electrical routing stays in circuit-core.
import { useMemo, useEffect } from "react";
import { CanvasTexture, SRGBColorSpace } from "three";
import { PICO, PITCH } from "./coords";

function ink() {
  const w = PICO.width,
    h = PICO.length;
  const c = document.createElement("canvas");
  c.width = Math.round(w * 24);
  c.height = Math.round(h * 24);
  const ctx = c.getContext("2d")!;
  ctx.scale(c.width / w, c.height / h);
  ctx.translate(w / 2, h / 2);
  ctx.lineJoin = "round";
  ctx.lineWidth = 0.14;
  ctx.strokeStyle = "rgba(10,70,44,.42)";
  function line(...pts: [number, number][]) {
    ctx.beginPath();
    for (const [x, y] of pts) ctx.lineTo(x, y);
    ctx.stroke();
  }
  function via(x: number, y: number) {
    ctx.beginPath();
    ctx.arc(x, y, 0.19, 0, 2 * Math.PI);
    ctx.fillStyle = "#163f41";
    ctx.fill();
    ctx.strokeStyle = "#d2be7a";
    ctx.lineWidth = 0.07;
    ctx.stroke();
  }
  ctx.save();
  for (const s of [-1, 1])
    for (let i = 2; i < 17; i++) {
      const z = (i - 9.5) * PITCH,
        k = 7.35 - Math.abs(i - 9) * 0.3;
      line([s * 8.85, z], [s * 7.85, z], [s * k, z * 0.69], [s * k, z * 0.38], [s * 3, z * 0.18 - 3.1]);
    }
  ctx.restore();
  for (const s of [-1, 1]) for (let n = 0; n < 6; n++) via(s * 6.89, 7 + n * 1.85);
  ctx.fillStyle = "#f1f5ec";
  ctx.font = "bold 0.93px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("BOOTSEL", -3.6, -14.35);
  ctx.fillText("DEBUG", 0, 5.68);
  ctx.fillText("LED", -6, -18.9);
  ctx.strokeStyle = "#eef2dc";
  ctx.lineWidth = 0.38;
  line([0, 17.1], [0, 21.65], [-2.85, 21.65], [-2.85, 24.75], [2.85, 24.75], [2.85, 21.65], [0, 21.65]);
  ctx.lineWidth = 0.17;
  for (const x of [-5.85, 5.85]) for (let j = 0; j < 4; j++) line([x, 21 - j * 0.65], [x + Math.sign(x) * 1.1, 21 - j * 0.65]);
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function BoardPrint({ opacity }: { opacity: number }) {
  const texture = useMemo(() => ink(), []);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, PICO.pcbY + PICO.pcbThickness / 2 + 0.012, PICO.centerZ]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <planeGeometry args={[PICO.width, PICO.length]} />
      <meshBasicMaterial map={texture} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
