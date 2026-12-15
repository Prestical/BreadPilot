import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BOARD_LIST } from "../src/board";
import { pinoutMarkdown } from "../src/pinout-text";

/** One generated pinout text per board (data/boards/<id>.pinout.generated.md); a test fails if one is stale. */
export const pinoutPath = (id: string) => fileURLToPath(new URL(`../../../data/boards/${id}.pinout.generated.md`, import.meta.url));

for (const board of BOARD_LIST) {
  writeFileSync(pinoutPath(board.id), pinoutMarkdown(board));
  console.log(`wrote ${pinoutPath(board.id)}`);
}
