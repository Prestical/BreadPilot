// Board words for the page (M22): what a project's board is called and how it is programmed, from the board
// files. Kept apart from boardChoice.ts (which board is picked), so any view can use it.
import { getBoard } from "@breadpilot/circuit-core";

/** "Pico", "Uno": the name used in running text. */
export const boardShort = (boardId: string): string => getBoard(boardId)?.shortName ?? "Pico";
export const boardName = (boardId: string): string => getBoard(boardId)?.name ?? boardId;
/** Programmed with an Arduino C++ sketch (the Uno) rather than MicroPython. */
export const isSketchBoard = (boardId: string): boolean => getBoard(boardId)?.codeLanguage === "arduino-cpp";
