// 20.6a (user, 03/12/2026: "click the buttons or turn knobs easily"): while a program runs on a
// table, its buttons, switches and knobs are used on the 3D parts themselves. A button is pressed
// while held, a switch flips on a click, a knob turns by dragging up (more) or down (less). The
// camera holds still during a press or a drag.
import { useEffect, useRef, type ReactNode } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import { useRun } from "../run/runStore";
import type { TryControl } from "../steps/tryControls";

/** How far a drag turns a knob from one end to the other, in screen pixels. */
export const KNOB_DRAG_PX = 160;

/** A knob's value after a vertical drag (up = more), kept in the knob's range. */
export function knobAfterDrag(c: Pick<TryControl, "min" | "max">, start: number, dy: number): number {
  const v = start - (dy / KNOB_DRAG_PX) * (c.max - c.min);
  return Math.min(c.max, Math.max(c.min, v));
}

/** The other position of a switch (its two options), from the one it's in. */
export function flipped(c: Pick<TryControl, "options" | "value">, value: number): number {
  const [a, b] = c.options ?? [{ label: "", value: 0 }, { label: "", value: 1 }];
  return value === a.value ? b.value : a.value;
}

const cursor = (c: string) => {
  document.body.style.cursor = c;
};

export function PartInput({ control, index, value, children }: { control: TryControl; index: number; value: number; children: ReactNode }) {
  const setValue = useRun((s) => s.setValue);
  const setGrabbing = useRun((s) => s.setGrabbing);
  // The release (and a knob's drag) is followed on the window, not by capturing the pointer on the
  // 3D object: a capture left behind when the part goes (the run closed while held) made React
  // Three Fiber throw on unmount.
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);

  const follow = (onMove: ((e: PointerEvent) => void) | null, onUp: () => void) => {
    cleanup.current?.();
    const up = () => {
      done();
      onUp();
    };
    const done = () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (onMove) window.removeEventListener("pointermove", onMove);
      cleanup.current = null;
      setGrabbing(false);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    if (onMove) window.addEventListener("pointermove", onMove);
    cleanup.current = done;
    setGrabbing(true);
  };

  const hover = {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      cursor(control.kind === "slider" ? "ns-resize" : "pointer");
    },
    onPointerOut: () => cursor(""),
  };

  if (control.kind === "hold")
    return (
      <group
        {...hover}
        onPointerDown={(e) => {
          e.stopPropagation();
          setValue(index, 1);
          follow(null, () => setValue(index, 0));
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </group>
    );

  if (control.kind === "slider")
    return (
      <group
        {...hover}
        onPointerDown={(e) => {
          e.stopPropagation();
          const y = e.nativeEvent.clientY;
          const start = value;
          follow(
            (m) => setValue(index, knobAfterDrag(control, start, m.clientY - y)),
            () => {},
          );
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </group>
    );

  return (
    <group
      {...hover}
      onClick={(e) => {
        e.stopPropagation();
        setValue(index, flipped(control, value));
      }}
    >
      {children}
    </group>
  );
}
