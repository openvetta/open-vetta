import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => tmpdir(), isPackaged: false } }));
vi.mock("../logger.js", () => ({
	getAppLogger: () => ({ info: () => undefined, warn: () => undefined }),
}));
vi.mock("../runtimes/manager.js", () => ({
	getRuntimeManager: () => ({ shouldBlockGitCommand: () => false }),
}));
vi.mock("./plugin-catalog.js", () => ({
	listPlugins: () => [
		{
			id: "git",
			enabled: true,
			permissions: ["agent.command.run"],
			grantedPermissions: ["agent.command.run"],
			declaredCommands: ["git"],
			grantedCommandNames: ["git"],
		},
	],
}));

const { runPluginCommand } = await import("./command-runner.js");

/** Bytes that do not survive a UTF-8 round trip, like any .docx or image. */
const BINARY = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe, 0x80, 0x0a, 0xc3]);

function repositoryWithBinaryFile(): string {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "vetta-command-runner-")));
	execFileSync("git", ["init", "-q"], { cwd: root });
	writeFileSync(join(root, "report.docx"), BINARY);
	execFileSync("git", ["add", "report.docx"], { cwd: root });
	return root;
}

describe("插件命令的标准输出编码", () => {
	it("要求 base64 时原样交回二进制内容，插件能读出文件在仓库里的那一版", async () => {
		const root = repositoryWithBinaryFile();

		const result = await runPluginCommand("git", "git", ["cat-file", "blob", ":report.docx"], {
			cwd: root,
			stdoutEncoding: "base64",
		});

		expect(result.exitCode).toBe(0);
		expect(Buffer.from(result.stdout, "base64").equals(BINARY)).toBe(true);
	});

	it("默认仍按 UTF-8 文本返回", async () => {
		const root = repositoryWithBinaryFile();

		const result = await runPluginCommand("git", "git", ["ls-files"], { cwd: root });

		expect(result.stdout).toBe("report.docx\n");
	});

	it("拒绝不认识的编码，而不是悄悄按文本返回", async () => {
		const root = repositoryWithBinaryFile();

		await expect(
			runPluginCommand("git", "git", ["ls-files"], {
				cwd: root,
				stdoutEncoding: "latin1" as "utf8",
			}),
		).rejects.toThrow('Command stdoutEncoding must be "utf8" or "base64"');
	});
});
