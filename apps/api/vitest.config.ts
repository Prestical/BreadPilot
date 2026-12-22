import { defineProject } from "vitest/config";
import { WASM_ARGV } from "../../vitest.wasm";

export default defineProject({
  test: { name: "api", environment: "node", execArgv: WASM_ARGV },
});
