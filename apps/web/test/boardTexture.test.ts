// M20 20.1: the helpers that paint the lesson onto the whiteboard (scene/room/boardTexture.ts).
// The painting itself needs a browser's layout; it was checked in the browser pane.
import { describe, expect, it } from "vitest";
import { cssAlpha, shownText, wordsOf } from "../src/scene/room/boardTexture";

describe("board painting helpers", () => {
  it("reads a colour's alpha the way getComputedStyle reports it", () => {
    expect(cssAlpha("rgb(28, 36, 48)")).toBe(1);
    expect(cssAlpha("rgba(0, 0, 0, 0)")).toBe(0);
    expect(cssAlpha("rgba(28, 36, 48, 0.14)")).toBeCloseTo(0.14, 6);
    expect(cssAlpha("color(srgb 0.2 0.5 0.4 / 0.1)")).toBeCloseTo(0.1, 6);
    expect(cssAlpha("color(srgb 0.2 0.5 0.4 / 50%)")).toBeCloseTo(0.5, 6);
    expect(cssAlpha("transparent")).toBe(0);
    expect(cssAlpha("")).toBe(0);
  });

  it("shows text as CSS text-transform does", () => {
    expect(shownText("Chapter 1", "uppercase")).toBe("CHAPTER 1");
    expect(shownText("Chapter 1", "none")).toBe("Chapter 1");
  });

  it("splits a text into words with their positions (spaces are the layout's job)", () => {
    expect(wordsOf("  Pin 21 →  next")).toEqual([
      { word: "Pin", at: 2 },
      { word: "21", at: 6 },
      { word: "→", at: 9 },
      { word: "next", at: 12 },
    ]);
  });
});
