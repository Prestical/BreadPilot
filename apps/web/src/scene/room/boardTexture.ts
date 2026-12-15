// M20 20.1 (user, 28/11/2026: the whiteboard's text glitched while the camera moved): what you
// see on the whiteboard is a picture painted onto the 3D board, so it can never come loose from
// the board at any angle. The picture is painted from the real lesson text (an invisible DOM panel
// laid out at the board's size): the browser lays the text out, and this copies every box, border,
// word and icon at the same place onto a canvas. So the invisible real text, which takes the
// clicks, the keyboard and screen readers, lines up with what is painted.

/** The board's white, behind the text. */
export const BOARD_BG = "#f7f8f6";

/** Alpha of a CSS colour as getComputedStyle reports it (rgb(), rgba(), color(srgb … / a), transparent). */
export function cssAlpha(color: string): number {
  if (!color || color === "transparent") return 0;
  const slash = /\/\s*([\d.]+%?)\s*\)$/.exec(color);
  if (slash) return slash[1]!.endsWith("%") ? parseFloat(slash[1]!) / 100 : parseFloat(slash[1]!);
  const rgba = /^rgba\(([^)]+)\)$/.exec(color);
  if (rgba) {
    const parts = rgba[1]!.split(",").map((p) => p.trim());
    return parts.length >= 4 ? parseFloat(parts[3]!) : 1;
  }
  return 1;
}

/** Text as CSS text-transform shows it. */
export function shownText(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  return text;
}

/** The words of a text node with where each starts (white space is the layout's job). */
export function wordsOf(text: string): { word: string; at: number }[] {
  return [...text.matchAll(/\S+/g)].map((m) => ({ word: m[0], at: m.index! }));
}

const icons = new Map<string, HTMLImageElement>();

/** An inline SVG icon as an image (loaded once per look); `onLoad` repaints when it arrives. */
function iconImage(svg: SVGSVGElement, color: string, onLoad: () => void): HTMLImageElement | null {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone).replaceAll("currentColor", color))}`;
  const hit = icons.get(src);
  if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null;
  const img = new Image();
  img.onload = onLoad;
  img.src = src;
  icons.set(src, img);
  return null;
}

/**
 * Paints `panel` (its own size, CSS px) onto `ctx` at `scale`. The panel's transform and clip are
 * lifted for the measurement and put back before returning, so nothing is drawn in between.
 * `repaint` is called when something painted later becomes ready (an icon image).
 */
export function paintPanel(panel: HTMLElement, ctx: CanvasRenderingContext2D, width: number, height: number, scale: number, repaint: () => void): void {
  const transform = panel.style.transform;
  const clip = panel.style.clipPath;
  panel.style.transform = "none";
  panel.style.clipPath = "";
  try {
    const base = panel.getBoundingClientRect();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = BOARD_BG;
    ctx.fillRect(0, 0, width, height);

    // Opacity of an element inside the panel (the panel's own is 0: it is invisible on purpose).
    const opacity = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && e !== panel; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity) || 0;
      return o;
    };
    const box = (r: DOMRect) => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });

    // Boxes: backgrounds, borders, focus rings, icons.
    for (const el of panel.querySelectorAll("*")) {
      if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const b = box(r);
      ctx.globalAlpha = opacity(el);
      if (el instanceof SVGSVGElement) {
        const img = iconImage(el, cs.color, repaint);
        if (img) ctx.drawImage(img, b.x, b.y, b.w, b.h);
        continue;
      }
      const radius = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, b.w / 2, b.h / 2);
      // A lesson's picture (with its rounded corners); one still loading is painted when it arrives.
      if (el instanceof HTMLImageElement) {
        if (!el.complete) el.addEventListener("load", repaint, { once: true });
        else if (el.naturalWidth > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(b.x, b.y, b.w, b.h, radius);
          ctx.clip();
          ctx.drawImage(el, b.x, b.y, b.w, b.h);
          ctx.restore();
        }
        continue;
      }
      if (cssAlpha(cs.backgroundColor) > 0) {
        ctx.fillStyle = cs.backgroundColor;
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, radius);
        ctx.fill();
      }
      const bw = parseFloat(cs.borderTopWidth) || 0;
      if (bw > 0 && cs.borderTopStyle !== "none" && cssAlpha(cs.borderTopColor) > 0) {
        ctx.strokeStyle = cs.borderTopColor;
        ctx.lineWidth = bw;
        ctx.beginPath();
        ctx.roundRect(b.x + bw / 2, b.y + bw / 2, b.w - bw, b.h - bw, Math.max(0, radius - bw / 2));
        ctx.stroke();
      }
      if (el.matches(":focus-visible")) {
        ctx.strokeStyle = cs.outlineColor && cssAlpha(cs.outlineColor) > 0 ? cs.outlineColor : "#2f7a6d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, radius + 3);
        ctx.stroke();
      }
    }

    // Words, each where the browser put it.
    ctx.textBaseline = "middle";
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest("svg")) continue;
      const cs = getComputedStyle(parent);
      if (cs.display === "none" || cs.visibility === "hidden") continue;
      ctx.globalAlpha = opacity(parent);
      ctx.fillStyle = cs.color;
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ctx.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
      const text = node.textContent ?? "";
      for (const { word, at } of wordsOf(text)) {
        range.setStart(node, at);
        range.setEnd(node, at + word.length);
        const r = range.getClientRects()[0];
        if (!r || r.width === 0) continue;
        const b = box(r);
        // Never wider than the page's own box for the word: the canvas can pick a wider cut of the
        // same font than the page (macOS: the big headings), and the words then ran into each other.
        ctx.fillText(shownText(word, cs.textTransform), b.x, b.y + b.h / 2, b.w);
      }
    }
    ctx.globalAlpha = 1;
    ctx.letterSpacing = "0px";
  } finally {
    panel.style.transform = transform;
    panel.style.clipPath = clip;
  }
}
