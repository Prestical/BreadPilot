// ← / → in the lessons: the same as Back and Next, so nobody has to reach for the buttons.

/** Which way a key press turns the page, or null when the key belongs to something else. */
export function lessonKey(e: KeyboardEvent): "next" | "back" | null {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return null;
  // Held down it would race through the lesson; with Alt or Cmd it is the browser's own shortcut.
  if (e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  // Text fields move their cursor and knobs turn with the arrows; an open window has the keyboard to itself.
  if ((e.target as Element | null)?.closest?.("input, textarea, select, [contenteditable]")) return null;
  if (document.querySelector("dialog[open], [aria-modal='true']")) return null;
  return e.key === "ArrowRight" ? "next" : "back";
}
