import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Desktop development process build inputs", () => {
	it("invalidates the Main bundle when bundled platform runtime outputs change", () => {
		const source = readFileSync(new URL("./build-dev-processes.mjs", import.meta.url), "utf8");

		// 按 packages/* 全量登记，只排除 dev 下 external 的包；运行时包不能混进排除名单。
		expect(source).toContain('join(repoRoot, "packages", entry.name, "package.json")');
		expect(source).toContain('join(repoRoot, "packages", entry.name, "dist")');
		const external = /mainExternalWorkspacePackages = new Set\(\[([^\]]*)\]\)/.exec(source)?.[1];
		expect(external).toBeDefined();
		expect(external).not.toContain("runtime-desktop");
		expect(external).not.toContain("runtime-node");
	});

	it("builds the mobile plugin view host that the main process serves from dist/", () => {
		const source = readFileSync(new URL("./build-dev-processes.mjs", import.meta.url), "utf8");

		expect(source).toContain('command: ["run", "build:plugin-view-host"]');
		expect(source).toContain('outputDir: join(desktopRoot, "dist", "plugin-view-host")');
	});
});
