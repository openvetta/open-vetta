import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runWithSandboxShellGrant } from "../sandbox-permissions.js";
import { createMacosSeatbeltCommandOperations } from "./macos-seatbelt.js";

const canRunSeatbelt = process.platform === "darwin" && existsSync("/usr/bin/sandbox-exec");

async function listen(): Promise<{ readonly server: Server; readonly port: number }> {
	const server = createServer((_request, response) => response.end("pong"));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address();
	if (!address || typeof address === "string") throw new Error("expected a TCP address");
	return { server, port: address.port };
}

describe.skipIf(!canRunSeatbelt)("macOS seatbelt command sandbox", () => {
	let home: string;
	let cwd: string;
	const servers: Server[] = [];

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
		for (const server of servers.splice(0)) server.close();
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

	it("lets vetta action reach the running action server and nothing else on loopback", async () => {
		const actionServer = await listen();
		const otherServer = await listen();
		servers.push(actionServer.server, otherServer.server);
		await mkdir(join(home, ".vetta"));
		await writeFile(
			join(home, ".vetta", "action-server.json"),
			JSON.stringify({ transport: "http", url: `http://127.0.0.1:${actionServer.port}`, token: "token" }),
		);
		await writeFile(join(home, ".vetta", "auth.json"), "secret");

		const endpoint = await run('cat "$VETTA_ACTION_RPC_ENDPOINT_FILE"');
		const action = await run(`curl -s --max-time 3 http://127.0.0.1:${actionServer.port}/`);
		const other = await run(`curl -s --max-time 3 http://127.0.0.1:${otherServer.port}/`);
		const secret = await run(`cat "${join(home, ".vetta", "auth.json")}"`);

		expect(endpoint).toMatchObject({ exitCode: 0, output: expect.stringContaining(`${actionServer.port}`) });
		expect(action).toEqual({ exitCode: 0, output: "pong" });
		expect(other.exitCode).not.toBe(0);
		expect(secret).toMatchObject({ exitCode: 1, output: expect.stringContaining("Operation not permitted") });
	});

	it("opens the network only for a command granted network, and keeps file restrictions", async () => {
		const server = await listen();
		servers.push(server.server);
		await mkdir(join(home, ".ssh"));
		await writeFile(join(home, ".ssh", "id_ed25519"), "secret");
		const withNetwork = <T>(callback: () => Promise<T>) =>
			runWithSandboxShellGrant(cwd, { allowReadRoots: [], allowWriteRoots: [], escalation: "network" }, callback);
		const fetchServer = `curl -s --max-time 3 http://127.0.0.1:${server.port}/`;

		const offline = await run(fetchServer);
		const online = await withNetwork(() => run(fetchServer));
		const secret = await withNetwork(() => run(`cat "${join(home, ".ssh", "id_ed25519")}"`));
		const deniedWrite = await withNetwork(() => run(`touch "${join(home, ".ssh", "authorized_keys")}"`));

		expect(offline.exitCode).not.toBe(0);
		expect(online).toEqual({ exitCode: 0, output: "pong" });
		expect(secret).toMatchObject({ exitCode: 1, output: expect.stringContaining("Operation not permitted") });
		expect(deniedWrite).toMatchObject({ exitCode: 1, output: expect.stringContaining("Operation not permitted") });
	});

	it("keeps the user's git identity although HOME is an empty per-call directory", async () => {
		await writeFile(join(home, ".gitconfig"), "[user]\n\temail = sandbox@example.com\n");

		const result = await run('test ! -e "$HOME/.gitconfig" && git config --global user.email');

		expect(result).toMatchObject({ exitCode: 0, output: expect.stringContaining("sandbox@example.com") });
	});
});
