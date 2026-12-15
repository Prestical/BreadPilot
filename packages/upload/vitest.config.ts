import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "upload", environment: "node" },
});
