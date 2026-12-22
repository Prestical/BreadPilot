import { defineProject } from "vitest/config";
import { WASM_ARGV } from "../../vitest.wasm";

// M22 U6: the Uno emulator tests run 20 s of Uno time and take 3-4.5 s alone; 20 s leaves room when the whole
// suite shares the CPU.
export default defineProject({
  test: { name: "sim", environment: "node", execArgv: WASM_ARGV, testTimeout: 20_000 },
});
