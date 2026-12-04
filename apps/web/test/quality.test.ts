// M20 20.2d: 3D quality presets (src/perf/quality.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { QUALITIES, QUALITY, QUALITY_KEY, qualityChoice, setQualityChoice } from "../src/perf/quality";

describe("quality presets", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("go up step by step from Low to High", () => {
    const [low, balanced, high] = QUALITIES.map((q) => QUALITY[q]);
    for (const k of ["maxDpr", "shadowMapSize", "shadowRadius", "envResolution", "roundedSmoothness"] as const) {
      expect(low![k]).toBeLessThan(balanced![k]);
      expect(balanced![k]).toBeLessThan(high![k]);
    }
  });

  it("Balanced is the room as it was before presets (no change for anyone who never picks one)", () => {
    expect(QUALITY.balanced).toMatchObject({ shadowMapSize: 2048, shadowRadius: 3, envResolution: 128, smallProps: true, roundedSmoothness: 3 });
  });

  it("Low only drops small props: shadows stay on, maps stay powers of two", () => {
    expect(QUALITY.low.smallProps).toBe(false);
    expect(QUALITY.balanced.smallProps && QUALITY.high.smallProps).toBe(true);
    for (const q of QUALITIES) expect(Math.log2(QUALITY[q].shadowMapSize) % 1).toBe(0);
    for (const q of QUALITIES) expect(QUALITY[q].maxDpr).toBeGreaterThanOrEqual(1);
  });

  it("is saved on this computer; Balanced is the default and removes the saved value", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    vi.stubGlobal("window", { dispatchEvent: () => true });
    expect(qualityChoice()).toBe("balanced");
    setQualityChoice("low");
    expect(store.get(QUALITY_KEY)).toBe("low");
    expect(qualityChoice()).toBe("low");
    setQualityChoice("balanced");
    expect(store.has(QUALITY_KEY)).toBe(false);
    store.set(QUALITY_KEY, "ultra");
    expect(qualityChoice()).toBe("balanced");
  });
});
