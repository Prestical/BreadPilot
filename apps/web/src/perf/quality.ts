// M20 20.2d: 3D quality presets (Settings → Appearance), saved on this computer like the theme.
// Balanced is the default and is what the room looked like before presets existed. Low keeps the
// room recognisable (walls, furniture, whiteboard, posters, lamp) and drops only small props and
// fine detail; the circuit itself looks the same in all three.
import { useSyncExternalStore } from "react";

export type Quality = "low" | "balanced" | "high";
export const QUALITIES: Quality[] = ["low", "balanced", "high"];
export const QUALITY_KEY = "breadpilot.quality";
const CHANGED = "breadpilot-quality";

export interface QualitySettings {
  /** Highest pixel ratio drawn (sharpness on Retina screens; 2 = four times the pixels of 1). */
  maxDpr: number;
  /** The key light's shadow map, pixels a side. */
  shadowMapSize: number;
  /** Shadow edge softness (PCF radius). */
  shadowRadius: number;
  /** Resolution of the reflections' environment map. */
  envResolution: number;
  /** Small decorations: tools on the pegboard, markers and eraser, spools, shelf boxes. */
  smallProps: boolean;
  /** Segments in rounded furniture edges. */
  roundedSmoothness: number;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: { maxDpr: 1, shadowMapSize: 1024, shadowRadius: 1.5, envResolution: 64, smallProps: false, roundedSmoothness: 2 },
  balanced: { maxDpr: 1.5, shadowMapSize: 2048, shadowRadius: 3, envResolution: 128, smallProps: true, roundedSmoothness: 3 },
  high: { maxDpr: 2, shadowMapSize: 4096, shadowRadius: 4, envResolution: 256, smallProps: true, roundedSmoothness: 4 },
};

export const QUALITY_LABEL: Record<Quality, { name: string; hint: string }> = {
  low: { name: "Low", hint: "For older or slower computers: fewer small details, softer shadows." },
  balanced: { name: "Balanced", hint: "Smooth on most computers." },
  high: { name: "High", hint: "Sharpest on Retina screens and fast graphics." },
};

export function qualityChoice(): Quality {
  try {
    const v = localStorage.getItem(QUALITY_KEY);
    return v === "low" || v === "high" ? v : "balanced";
  } catch {
    return "balanced";
  }
}

export function setQualityChoice(q: Quality): void {
  try {
    if (q === "balanced") localStorage.removeItem(QUALITY_KEY);
    else localStorage.setItem(QUALITY_KEY, q);
  } catch {
    /* storage blocked: lasts until reload */
  }
  window.dispatchEvent(new Event(CHANGED));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}

export const useQuality = () => useSyncExternalStore(subscribe, qualityChoice, () => "balanced" as Quality);
