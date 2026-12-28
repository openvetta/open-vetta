import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const projectRoot = join(import.meta.dirname, "..");

/** `--pure` starts no plugin hot-reload process; by default every bundled plugin gets its own. */
export function resolveDevHomeEnvironment(args, environment = process.env) {
	const unknown = args.filter((arg) => arg !== "--pure");
	if (unknown.length > 0) throw new Error(`Unknown dev:home option: ${unknown.join(" ")} (supported: --pure)`);
	return {
		...environment,
		VETTA_CONFIG_DIR: ".vetta",
		...(args.includes("--pure") ? { VETTA_PLUGIN_DEV: "", VETTA_PLUGIN_DEV_ROOTS: "" } : {}),
	};
}

function main() {
	const child = spawn(process.execPath, ["run", "dev"], {
		cwd: projectRoot,
		env: resolveDevHomeEnvironment(process.argv.slice(2)),
		stdio: "inherit",
	});
	// Ctrl+C reaches the whole process group; stay until the dev processes have finished shutting down.
	process.on("SIGINT", () => {});
	process.on("SIGTERM", () => child.kill("SIGTERM"));
	child.once("error", (error) => {
		console.error(error);
		process.exitCode = 1;
	});
	child.once("exit", (code) => {
		process.exitCode = code ?? 1;
	});
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
