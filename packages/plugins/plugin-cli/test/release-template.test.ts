import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPluginProject } from "../src/init.js";
import { RELEASE_WORKFLOW_PATH, renderReleaseWorkflow } from "../src/release-template.js";

const created: string[] = [];

function scratch(): string {
	const root = mkdtempSync(join(tmpdir(), "vetta-plugin-release-"));
	created.push(root);
	return root;
}

function write(path: string, content: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
}

/** Runs the workflow's own script on a repository of the given plugins, with npm and gh recorded. */
function release(tag: string, plugins: Record<string, { id: string; version: string }>) {
	const root = scratch();
	const repo = join(root, "repo");
	const log = join(root, "log");
	for (const [dir, manifest] of Object.entries(plugins)) write(join(repo, dir, "plugin.json"), JSON.stringify(manifest));
	execFileSync("git", ["init", "-q"], { cwd: repo });
	execFileSync("git", ["add", "."], { cwd: repo });
	for (const name of ["npm", "gh"]) {
		const path = join(root, "bin", name);
		write(path, `#!/bin/sh\necho "${name} $*" >> "${log}"\n`);
		chmodSync(path, 0o755);
	}
	const script = renderReleaseWorkflow()
		.split("        run: |\n")[1]!
		.replace(/^ {10}/gm, "");
	const result = spawnSync("bash", ["-c", script], {
		cwd: repo,
		encoding: "utf8",
		env: { ...process.env, PATH: `${join(root, "bin")}:${process.env.PATH}`, TAG: tag },
	});
	const calls = existsSync(log) ? readFileSync(log, "utf8") : "";
	return {
		status: result.status,
		output: result.stdout + result.stderr,
		// git and the shell may order the plugins differently on another machine.
		published: (calls.match(/[^/\s]+\.vettapkg/g) ?? []).sort(),
		created: /gh release create (\S+)/.exec(calls)?.[1],
	};
}

afterEach(() => {
	while (created.length) rmSync(created.pop()!, { recursive: true, force: true });
});

describe("the release workflow", () => {
	const several = {
		"plugins/foo": { id: "foo", version: "1.2.0" },
		"plugins/foo-view": { id: "foo-view", version: "0.3.0" },
	};

	it("publishes the only plugin of a repository for a plain version tag", () => {
		const result = release("v1.2.0", { ".": { id: "foo", version: "1.2.0" } });
		expect(result).toMatchObject({ status: 0, created: "v1.2.0", published: ["foo-1.2.0.vettapkg"] });
	});

	it("publishes just the named plugin, or all of them", () => {
		expect(release("foo-view-v0.3.0", several).published).toEqual(["foo-view-0.3.0.vettapkg"]);
		expect(release("v3", several).published).toEqual(["foo-1.2.0.vettapkg", "foo-view-0.3.0.vettapkg"]);
	});

	it("accepts a prerelease whose name contains a v", () => {
		for (const version of ["1.2.0-dev.1", "1.2.0-preview.1"]) {
			const only = { ".": { id: "foo", version } };
			expect(release(`v${version}`, only)).toMatchObject({ status: 0, published: [`foo-${version}.vettapkg`] });
			expect(release(`foo-v${version}`, only)).toMatchObject({ status: 0, published: [`foo-${version}.vettapkg`] });
		}
	});

	it("stops before publishing when the tag and the plugin disagree", () => {
		const wrongVersion = release("foo-v1.3.0", several);
		expect(wrongVersion.status).toBe(1);
		expect(wrongVersion.output).toContain("is version 1.2.0, but the tag says 1.3.0");
		expect(wrongVersion.created).toBeUndefined();
		expect(release("bar-v1.0.0", several)).toMatchObject({ status: 1, created: undefined });
	});
});

describe("scaffolding", () => {
	it("adds the workflow to a repository of its own only", () => {
		const own = join(scratch(), "demo");
		expect(initPluginProject({ targetDir: own, pluginId: "demo", displayName: "Demo" }).files).toContain(
			RELEASE_WORKFLOW_PATH,
		);
		const shared = scratch();
		mkdirSync(join(shared, ".git"));
		const nested = initPluginProject({ targetDir: join(shared, "plugins", "demo"), pluginId: "demo", displayName: "Demo" });
		expect(nested.files).not.toContain(RELEASE_WORKFLOW_PATH);
		expect(existsSync(join(shared, ".github"))).toBe(false);
	});

	it("matches the copy in the manual", () => {
		const manual = readFileSync(join(__dirname, "../../../../docs/plugin/publishing.md"), "utf8");
		expect(manual).toContain(renderReleaseWorkflow());
	});
});
