import { defineProject } from "vitest/config";
import { WASM_ARGV } from "../../vitest.wasm";

// Only pure modules are unit-tested here (tutorial engine, scene model); no DOM needed.
export default defineProject({
  test: { name: "web", environment: "node", execArgv: WASM_ARGV, include: ["test/**/*.test.ts"] },
});
