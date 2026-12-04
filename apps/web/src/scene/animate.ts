// M20 20.2b: the 3D view draws only when something changes (frameloop "demand"). Things that
// animate by themselves ask for frames while they do. A pulse is a slow glow, so it asks 30 times a
// second, not 60: half the work while a step pulses, nothing at all when nothing does.
import { useEffect } from "react";
import { useThree } from "@react-three/fiber";

/** Frames a second an animation asks for while `active`. */
export const PULSE_FPS = 30;

export function useKeepAnimating(active: boolean, fps = PULSE_FPS): void {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    if (!active) return;
    invalidate();
    const t = setInterval(() => invalidate(), 1000 / fps);
    return () => clearInterval(t);
  }, [active, fps, invalidate]);
}
