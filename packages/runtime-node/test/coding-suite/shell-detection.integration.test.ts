import { describe, expect, it } from "vitest";
import { detectShellCandidatePaths, findGitBash, listWslDistros, probeShellPaths } from "../../src/coding/index.js";

/**
 * 真机探测：这几条断言的是「这台机器上确实存在什么」，所以只在有对应工具的平台上跑。
 * 单元测试已经用假宿主覆盖了判定逻辑，这里补的是「假宿主模拟不出来的真实输出」。
 */
describe("真机探测（Windows）", () => {
	const isWindows = process.platform === "win32";

	it.skipIf(!isWindows)("能列出至少一个 shell，且每个候选的路径都真实存在", async () => {
		const candidates = detectShellCandidatePaths();

		expect(candidates.length).toBeGreaterThan(0);
		for (const candidate of candidates) {
			const { existsSync } = await import("node:fs");
			expect(existsSync(candidate.path)).toBe(true);
			expect(candidate.name.length).toBeGreaterThan(0);
		}
	});

	it.skipIf(!isWindows)("真机版本探测能问出 pwsh 与 cmd 的版本，Windows PowerShell 也不为空", async () => {
		const detected = detectShellCandidatePaths();
		const probed = await probeShellPaths(detected.map((candidate) => candidate.path));
		const byKind = (kind: string) => probed.filter((candidate) => candidate.kind === kind);

		// 这台机器上 pwsh 与 cmd 一定存在，且它们的探测参数是真实的。
		for (const candidate of byKind("powershell")) {
			expect(candidate.version, `${candidate.path} 应该能问出版本`).toBeTruthy();
		}
		for (const candidate of byKind("cmd")) {
			expect(candidate.version).toBeTruthy();
		}
	});

	it.skipIf(!isWindows)("Git Bash 若存在，必须以 posix 种类出现（参数才会是 -lc）", () => {
		const gitBash = findGitBash();
		if (!gitBash) return;
		const candidate = detectShellCandidatePaths().find((entry) => entry.path === gitBash);

		expect(candidate?.kind).toBe("posix");
	});

	it.skipIf(!isWindows)("WSL 发行版列表来自真实 wsl.exe，且不含 wsl 自己的警告行", () => {
		const distros = listWslDistros();

		for (const distro of distros) {
			expect(distro.name.startsWith("wsl")).toBe(false);
			expect(distro.name.trim()).toBe(distro.name);
		}
	});

	it.skipIf(isWindows)("非 Windows 上不尝试探测 WSL", () => {
		expect(listWslDistros()).toEqual([]);
	});
});
