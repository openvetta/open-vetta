import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative } from "node:path";
import { resolveLinuxBubblewrapPath } from "@vetta/runtime-node/sandbox";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resolveLinuxBubblewrapBinary } from "./binary-resolver.js";
import { assertSandboxAvailableForMode } from "./capability.js";

vi.mock("electron", () => ({ app: { isPackaged: true } }));

let resourcesPath: string;

beforeEach(() => {
	resourcesPath = mkdtempSync(join(tmpdir(), "vetta-resources-"));
	vi.stubGlobal("process", { ...process, platform: "linux", resourcesPath });
	vi.stubEnv("VETTA_LINUX_BWRAP_PATH", "");
	vi.stubEnv("PATH", "");
});

afterEach(() => {
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	rmSync(resourcesPath, { recursive: true, force: true });
});

it("selects the packaged Bubblewrap for a session created before the startup probe", () => {
	const bundled = join(resourcesPath, "sandbox", "linux", process.arch, "bwrap");
	mkdirSync(dirname(bundled), { recursive: true });
	writeFileSync(bundled, "", { mode: 0o755 });

	expect(resolveLinuxBubblewrapPath(resolveLinuxBubblewrapBinary()?.path)).toBe(bundled);
});

it("uses Bubblewrap from PATH when the system has no bundled binary or which command", () => {
	const bin = join(resourcesPath, "bin");
	mkdirSync(bin);
	mkdirSync(join(resourcesPath, "bwrap"));
	const systemBinary = join(bin, "bwrap");
	writeFileSync(systemBinary, "", { mode: 0o755 });
	vi.stubEnv("PATH", [resourcesPath, bin].join(delimiter));

	expect(resolveLinuxBubblewrapPath(resolveLinuxBubblewrapBinary()?.path)).toBe(systemBinary);
});

it("reports a missing configured binary only when sandbox mode is requested", async () => {
	const configured = join(resourcesPath, "missing");
	vi.stubEnv("VETTA_LINUX_BWRAP_PATH", relative(process.cwd(), configured));

	expect(resolveLinuxBubblewrapBinary()?.path).toBe(configured);
	await assertSandboxAvailableForMode("full-access", async () => "sandbox");
	await expect(assertSandboxAvailableForMode("sandbox", async () => "sandbox")).rejects.toThrow(
		`Configured Linux sandbox binary does not exist: ${configured}`,
	);
});
