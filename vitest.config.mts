import { defineConfig } from "vitest/config";

export default defineConfig({
  // The `@/` imports of tsconfig.json.
  resolve: { tsconfigPaths: true },
});
