import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  // The `@/` imports of tsconfig.json.
  resolve: { tsconfigPaths: true },
  // Other checkouts of this repository have the same tests.
  test: { exclude: [...configDefaults.exclude, "**/.claude/worktrees/**"] },
});
