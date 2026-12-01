import { accessSync, constants, existsSync, statSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { app } from "electron";

export type LinuxSandboxBackend = "bundled-bwrap" | "system-bwrap";

export interface ResolvedLinuxBubblewrapBinary {
	path: string;
	backend: LinuxSandboxBackend;
}

export function findOnPathUnix(binary: string): string | undefined {
	for (const entry of (process.env.PATH ?? "").split(delimiter)) {
		if (!entry) continue;
		const candidate = resolve(entry, binary);
		try {
			accessSync(candidate, constants.X_OK);
			if (statSync(candidate).isFile()) return candidate;
		} catch {
			// Ignore non-executable matches.
		}
	}

	return undefined;
}

function resolveBundledBubblewrapPath(): string {
	const arch = process.arch;
	if (app.isPackaged) {
		return join(process.resourcesPath, "sandbox", "linux", arch, "bwrap");
	}
	return join(process.cwd(), "..", "..", "packages", "runtime-core", "sandbox", "linux", arch, "bwrap");
}

export function resolveLinuxBubblewrapBinary(): ResolvedLinuxBubblewrapBinary | undefined {
	if (process.platform !== "linux") return undefined;
	const configured = process.env.VETTA_LINUX_BWRAP_PATH?.trim();
	if (configured) return { path: resolve(configured), backend: "system-bwrap" };

	const bundled = resolveBundledBubblewrapPath();
	if (existsSync(bundled)) return { path: bundled, backend: "bundled-bwrap" };

	const system = findOnPathUnix("bwrap") ?? findOnPathUnix("bubblewrap");
	return system ? { path: system, backend: "system-bwrap" } : undefined;
}
