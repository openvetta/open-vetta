import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMacosSeatbeltCommandOperations } from "./macos-seatbelt.js";

const canRunSeatbelt = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");

describe.skipIf(!canRunSeatbelt)("macOS seatbelt command sandbox", () => {
	let home: string;
	let cwd: string;

	beforeEach(async () => {
		home = await realpath(await mkdtemp(join(tmpdir(), "vetta-seatbelt-home-")));
		cwd = join(home, "project");
		await mkdir(cwd);
		vi.stubEnv("HOME", home);
		vi.stubEnv("VETTA_HOME", "");
		vi.stubEnv("VETTA_CONFIG_DIR", "");
		vi.stubEnv("VETTA_ACTION_RPC_ENDPOINT_FILE", "");
	});

	afterEach(async () => {
		vi.unstubAllEnvs();
		await rm(home, { recursive: true, force: true });
	});

	async function run(command: string): Promise<{ readonly output: string; readonly exitCode: number | null }> {
		const operations = createMacosSeatbeltCommandOperations({
			resolveShell: () => ({ executable: "/bin/sh", args: ["-c"] }),
		});
		let output = "";
		const { exitCode } = await operations.exec(command, cwd, {
			onData: (chunk) => {
				output += chunk.toString();
			},
			env: { PATH: process.env.PATH, VETTA_CLI_APP_PATH: process.execPath },
		});
		return { output, exitCode };
	}

	it("keeps the user's git identity although HOME is an empty per-call directory", async () => {
		await writeFile(join(home, ".gitconfig"), "[user]\n\temail = sandbox@example.com\n");

		const result = await run('test ! -e "$HOME/.gitconfig" && git config --global user.email');

		expect(result).toMatchObject({ exitCode: 0, output: expect.stringContaining("sandbox@example.com") });
	});
});
