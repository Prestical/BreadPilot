import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "arduino", environment: "node" },
});
