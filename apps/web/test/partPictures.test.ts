// The Playground's parts tray shows a picture of each part (src/assets/parts, taken by tools/part-pictures).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COURSE_PARTS, UNO_PARTS } from "../src/playground/playground";
import { PART_PICTURES, PlaygroundPanel } from "../src/playground/PlaygroundPanel";

describe("the parts tray's pictures", () => {
  it("has one for every part in the tray and for the wire, and no others", () => {
    expect(Object.keys(PART_PICTURES).sort()).toEqual([...new Set([...COURSE_PARTS, ...UNO_PARTS, "wire"])].sort());
  });
  it("shows the parts as picture cards with their names", () => {
    // Rendered without a page, the store gives its first state: the Pico's empty bench.
    const cards = renderToStaticMarkup(createElement(PlaygroundPanel)).match(/<button[^>]*class="pg-card".*?<\/button>/g)!;
    expect(cards).toHaveLength(COURSE_PARTS.length + 1);
    for (const c of cards) expect(c).toMatch(/<img .*class="pg-name">\w+/);
  });
});
