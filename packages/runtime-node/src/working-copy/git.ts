import { spawn } from "node:child_process";

const GIT_TIMEOUT_MS = 120_000;

export interface GitRun<T extends string | Buffer> {
	readonly code: number;
	readonly stdout: T;
	readonly stderr: string;
}

export interface GitRunOptions {
	readonly env?: NodeJS.ProcessEnv;
	readonly input?: Buffer;
}

/** One git executable, chosen by the host (Vetta's managed git or the system one). */
export class Git {
	constructor(readonly executable: string) {}

	run(cwd: string, args: readonly string[], options?: GitRunOptions): Promise<GitRun<string>> {
		return this.spawn(cwd, args, options).then((result) => ({ ...result, stdout: result.stdout.toString("utf8") }));
	}

	raw(cwd: string, args: readonly string[], options?: GitRunOptions): Promise<GitRun<Buffer>> {
		return this.spawn(cwd, args, options);
	}

	async ok(cwd: string, args: readonly string[], options?: GitRunOptions): Promise<string> {
		const result = await this.run(cwd, args, options);
		if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args[0]} failed (${result.code})`);
		return result.stdout;
	}

	private spawn(cwd: string, args: readonly string[], options?: GitRunOptions): Promise<GitRun<Buffer>> {
		return new Promise((resolve, reject) => {
			const child = spawn(this.executable, [...args], {
				cwd,
				env: { ...process.env, ...options?.env, GIT_TERMINAL_PROMPT: "0" },
				stdio: ["pipe", "pipe", "pipe"],
				timeout: GIT_TIMEOUT_MS,
				windowsHide: true,
			});
			const stdout: Buffer[] = [];
			const stderr: Buffer[] = [];
			child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
			child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
			child.on("error", reject);
			child.on("close", (code) => {
				resolve({ code: code ?? 1, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString("utf8") });
			});
			child.stdin.end(options?.input);
		});
	}
}
