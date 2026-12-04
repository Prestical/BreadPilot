// M20 20.1.1: the room's surfaces, drawn on canvases at run time (no image files, works offline):
// plaster walls, floor planks, the pegboard, soft contact shadows, posters and blueprints, drawer
// labels. Each is made once and shared. Posters show only general electronics facts (Ohm's law, the
// resistor colour code, how breadboard strips connect, an LED circuit), nothing board-specific.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from "three";
import { LEARN, ROOM_COLORS } from "./palette";

const cache = new Map<string, CanvasTexture>();

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function make(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, opts: { repeat?: boolean; color?: boolean } = {}): CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new CanvasTexture(canvas);
  if (opts.color !== false) tex.colorSpace = SRGBColorSpace;
  if (opts.repeat) tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}

/** Wall plaster: the wall colour with a very faint mottle (no visible pattern). */
export function plasterTexture(): CanvasTexture {
  return make(
    "plaster",
    256,
    256,
    (ctx) => {
      ctx.fillStyle = LEARN.walls;
      ctx.fillRect(0, 0, 256, 256);
      const rnd = seeded(11);
      for (let i = 0; i < 900; i++) {
        const v = rnd() < 0.5 ? 0 : 255;
        ctx.fillStyle = `rgba(${v},${v},${v},${0.006 + rnd() * 0.01})`;
        const r = 6 + rnd() * 14;
        ctx.beginPath();
        ctx.arc(rnd() * 256, rnd() * 256, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    { repeat: true },
  );
}

/** Floor: long oak planks, staggered joints, soft grain. One texture repeat = 1 m. */
export function floorTexture(): CanvasTexture {
  return make(
    "floor",
    1024,
    1024,
    (ctx) => {
      const rnd = seeded(5);
      const rows = 8; // 125 mm planks
      const ph = 1024 / rows;
      const base = [143, 116, 88];
      for (let r = 0; r < rows; r++) {
        let x = -rnd() * 600;
        while (x < 1024) {
          const len = 500 + rnd() * 700;
          const tone = 0.88 + rnd() * 0.22;
          ctx.fillStyle = `rgb(${base.map((c) => Math.round(c * tone)).join(",")})`;
          ctx.fillRect(x, r * ph, len, ph);
          for (let i = 0; i < 24; i++) {
            ctx.strokeStyle = `rgba(70, 48, 28, ${0.05 + rnd() * 0.08})`;
            ctx.lineWidth = 0.6 + rnd() * 1.2;
            const y = r * ph + rnd() * ph;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 6, x + len * 0.7, y + (rnd() - 0.5) * 6, x + len, y);
            ctx.stroke();
          }
          ctx.fillStyle = "rgba(55, 38, 22, 0.55)";
          ctx.fillRect(x, r * ph, 2, ph);
          x += len;
        }
        ctx.fillStyle = "rgba(55, 38, 22, 0.5)";
        ctx.fillRect(0, r * ph, 1024, 2);
      }
    },
    { repeat: true },
  );
}

/**
 * A soft, rounded dark patch (transparent edges): laid under a table leg, behind the whiteboard,
 * under the cabinet, so things look grounded without extra real-time shadows.
 */
export function softShadowTexture(): CanvasTexture {
  return make(
    "soft-shadow",
    128,
    128,
    (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
      g.addColorStop(0, "rgba(0,0,0,0.85)");
      g.addColorStop(0.55, "rgba(0,0,0,0.35)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    },
    { color: false },
  );
}

/** A soft rectangular shadow (for long objects: the whiteboard on the wall, the cabinet on the floor). */
export function softBoxShadowTexture(): CanvasTexture {
  return make(
    "soft-box-shadow",
    256,
    256,
    (ctx) => {
      ctx.filter = "blur(18px)";
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      ctx.fillRect(48, 48, 160, 160);
    },
    { color: false },
  );
}

/** Pegboard: board colour with a grid of holes, 25 mm apart. One repeat = 200 mm. */
export function pegboardTexture(): CanvasTexture {
  return make(
    "pegboard",
    256,
    256,
    (ctx) => {
      ctx.fillStyle = ROOM_COLORS.pegboard;
      ctx.fillRect(0, 0, 256, 256);
      for (let y = 16; y < 256; y += 32)
        for (let x = 16; x < 256; x += 32) {
          ctx.fillStyle = "rgba(60, 45, 30, 0.75)";
          ctx.beginPath();
          ctx.arc(x, y, 4.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "rgba(255,255,255,0.18)";
          ctx.beginPath();
          ctx.arc(x + 1, y + 1.4, 4.2, 0.2, Math.PI - 0.2);
          ctx.fill();
        }
    },
    { repeat: true },
  );
}

const INK = "#273038";
const PAPER = "#f6f3ea";
const BLUEPRINT = "#24507f";
const LINE = "#dce9f7";

function title(ctx: CanvasRenderingContext2D, text: string, y: number, color: string, size = 44) {
  ctx.fillStyle = color;
  ctx.font = `700 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, ctx.canvas.width / 2, y);
}

/** Poster: Ohm's law, the V = I × R triangle and its three forms. */
export function ohmPosterTexture(): CanvasTexture {
  return make("poster-ohm", 512, 704, (ctx) => {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, 512, 704);
    ctx.fillStyle = LEARN.accent;
    ctx.fillRect(0, 0, 512, 18);
    title(ctx, "Ohm's law", 92, INK);
    // Triangle with V on top, I and R below.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(256, 150);
    ctx.lineTo(436, 460);
    ctx.lineTo(76, 460);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(146, 340);
    ctx.lineTo(366, 340);
    ctx.moveTo(256, 340);
    ctx.lineTo(256, 460);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = `700 76px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("V", 256, 315);
    ctx.fillText("I", 196, 432);
    ctx.fillText("R", 316, 432);
    ctx.font = `600 34px system-ui, sans-serif`;
    ctx.fillText("V = I × R", 256, 540);
    ctx.fillText("I = V ÷ R", 256, 590);
    ctx.fillText("R = V ÷ I", 256, 640);
  });
}

/** The standard resistor colour code (digit per colour). */
export const RESISTOR_CODE: [string, string][] = [
  ["black", "#1b1b1b"],
  ["brown", "#7a4a26"],
  ["red", "#d0312d"],
  ["orange", "#ef7d22"],
  ["yellow", "#f2d025"],
  ["green", "#2f9a48"],
  ["blue", "#2f62c9"],
  ["violet", "#7d4fc4"],
  ["grey", "#8c8c8c"],
  ["white", "#f4f4f4"],
];

/** Poster: the resistor colour code, 0-9. */
export function colourCodePosterTexture(): CanvasTexture {
  return make("poster-colours", 512, 704, (ctx) => {
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, 512, 704);
    ctx.fillStyle = LEARN.accent;
    ctx.fillRect(0, 0, 512, 18);
    title(ctx, "Resistor colours", 84, INK, 40);
    // A resistor body with bands.
    ctx.fillStyle = "#d9c6a0";
    ctx.beginPath();
    ctx.roundRect(126, 118, 260, 70, 30);
    ctx.fill();
    ctx.fillStyle = "#8c8c8c";
    ctx.fillRect(40, 148, 86, 10);
    ctx.fillRect(386, 148, 86, 10);
    for (const [i, c] of ["#ef7d22", "#ef7d22", "#7a4a26", "#c9a227"].entries()) {
      ctx.fillStyle = c;
      ctx.fillRect(170 + i * 44 + (i === 3 ? 22 : 0), 118, 18, 70);
    }
    ctx.textAlign = "left";
    ctx.font = `600 30px system-ui, sans-serif`;
    RESISTOR_CODE.forEach(([name, hex], i) => {
      const y = 240 + i * 45;
      ctx.fillStyle = hex;
      ctx.fillRect(110, y - 26, 60, 34);
      ctx.strokeStyle = "rgba(0,0,0,0.25)";
      ctx.lineWidth = 2;
      ctx.strokeRect(110, y - 26, 60, 34);
      ctx.fillStyle = INK;
      ctx.fillText(String(i), 64, y);
      ctx.fillText(name, 194, y);
    });
  });
}

/** Blueprint: inside a breadboard, each row's 5 holes a-e (and f-j) are joined; the rails run along. */
export function breadboardBlueprintTexture(): CanvasTexture {
  return make("blueprint-breadboard", 704, 512, (ctx) => {
    ctx.fillStyle = BLUEPRINT;
    ctx.fillRect(0, 0, 704, 512);
    ctx.strokeStyle = "rgba(220,233,247,0.12)";
    ctx.lineWidth = 1;
    for (let x = 0; x < 704; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y < 512; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(704, y);
      ctx.stroke();
    }
    title(ctx, "Inside a breadboard", 62, LINE, 36);
    const cols = ["a", "b", "c", "d", "e", "", "f", "g", "h", "i", "j"];
    const x0 = 152;
    const y0 = 150;
    ctx.font = `600 20px system-ui, sans-serif`;
    ctx.textAlign = "center";
    cols.forEach((c, i) => {
      if (!c) return;
      ctx.fillStyle = LINE;
      ctx.fillText(c, x0 + 60 + i * 36, y0 - 18);
    });
    for (let r = 0; r < 6; r++) {
      const y = y0 + r * 50;
      // Rails on both sides.
      ctx.fillStyle = LINE;
      ctx.fillText(String(r + 1), x0 + 16, y + 7);
      for (const side of [0, 6]) {
        ctx.strokeStyle = LINE;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x0 + 60 + side * 36, y);
        ctx.lineTo(x0 + 60 + (side + 4) * 36, y);
        ctx.stroke();
        for (let k = 0; k < 5; k++) {
          ctx.fillStyle = BLUEPRINT;
          ctx.strokeStyle = LINE;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.rect(x0 + 60 + (side + k) * 36 - 7, y - 7, 14, 14);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    // The centre channel.
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = "rgba(220,233,247,0.6)";
    ctx.beginPath();
    ctx.moveTo(x0 + 60 + 5 * 36, y0 - 6);
    ctx.lineTo(x0 + 60 + 5 * 36, y0 + 260);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `500 22px system-ui, sans-serif`;
    ctx.fillStyle = LINE;
    ctx.fillText("5 holes in a row are joined; the channel splits them", 352, 470);
  });
}

/** Blueprint: an LED circuit as a schematic: 3.3 V → resistor → LED → GND. */
export function ledSchematicTexture(): CanvasTexture {
  return make("blueprint-led", 704, 512, (ctx) => {
    ctx.fillStyle = BLUEPRINT;
    ctx.fillRect(0, 0, 704, 512);
    title(ctx, "An LED circuit", 62, LINE, 36);
    ctx.strokeStyle = LINE;
    ctx.fillStyle = LINE;
    ctx.lineWidth = 4;
    ctx.lineJoin = "round";
    // Loop: left side up from GND to 3.3 V, across the top through the resistor, down through the LED.
    const L = 140;
    const R = 560;
    const T = 150;
    const B = 400;
    ctx.beginPath();
    ctx.moveTo(L, B);
    ctx.lineTo(L, T);
    ctx.lineTo(260, T);
    ctx.moveTo(400, T);
    ctx.lineTo(R, T);
    ctx.lineTo(R, 240);
    ctx.moveTo(R, 320);
    ctx.lineTo(R, B);
    ctx.lineTo(L, B);
    ctx.stroke();
    // Resistor (zigzag).
    ctx.beginPath();
    ctx.moveTo(260, T);
    for (let i = 0; i < 6; i++) ctx.lineTo(272 + i * 22, T + (i % 2 ? 18 : -18));
    ctx.lineTo(400, T);
    ctx.stroke();
    // LED: triangle pointing down + bar, two arrows out.
    ctx.beginPath();
    ctx.moveTo(R - 30, 240);
    ctx.lineTo(R + 30, 240);
    ctx.lineTo(R, 300);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(R - 30, 304);
    ctx.lineTo(R + 30, 304);
    ctx.moveTo(R, 304);
    ctx.lineTo(R, 320);
    ctx.stroke();
    for (const dy of [0, 26]) {
      ctx.beginPath();
      ctx.moveTo(R + 42, 252 + dy);
      ctx.lineTo(R + 72, 232 + dy);
      ctx.moveTo(R + 72, 232 + dy);
      ctx.lineTo(R + 58, 232 + dy);
      ctx.moveTo(R + 72, 232 + dy);
      ctx.lineTo(R + 66, 245 + dy);
      ctx.stroke();
    }
    // Ground symbol.
    ctx.beginPath();
    for (const [w, y] of [[44, B + 22], [28, B + 34], [12, B + 46]] as const) {
      ctx.moveTo(L - w / 2, y);
      ctx.lineTo(L + w / 2, y);
    }
    ctx.moveTo(L, B);
    ctx.lineTo(L, B + 22);
    ctx.stroke();
    ctx.font = `600 26px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText("3.3 V", L, T - 22);
    ctx.fillText("resistor", 330, T + 58);
    ctx.fillText("LED", R + 80, 300);
    ctx.fillText("GND", L + 70, B + 44);
  });
}

/**
 * The drawer cabinet's labels: one texture laid over the whole drawer grid, a small white label
 * near the top of each drawer, transparent in between (used with alphaTest).
 */
export function drawerLabelsTexture(names: string[], cols: number, rows: number): CanvasTexture {
  const cw = 160;
  const ch = 108;
  return make(`labels-${names.join("|")}-${cols}x${rows}`, cw * cols, ch * rows, (ctx) => {
    ctx.clearRect(0, 0, cw * cols, ch * rows);
    ctx.font = `600 19px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    names.slice(0, cols * rows).forEach((n, i) => {
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      ctx.fillStyle = ROOM_COLORS.label;
      ctx.beginPath();
      ctx.roundRect(x + 30, y + 16, cw - 60, 30, 4);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.fillText(n, x + cw / 2, y + 32, cw - 70);
    });
  });
}
