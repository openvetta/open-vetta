import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Vetta places managed worktrees under `.vetta/worktrees/`; exclude them so
		// root Vitest runs never discover and multiply tests across checked-out worktrees.
		exclude: [...configDefaults.exclude, ".vetta/**"],
	},
});
