import chalk from "chalk";
import { CONFIG_DIR_NAME } from "../../identity.js";
import type { ResourceAccessPort } from "../contracts/resource-access.js";

export async function resolvePromptInput(
	access: ResourceAccessPort,
	input: string | undefined,
	description: string,
	signal?: AbortSignal,
): Promise<string | undefined> {
	if (!input) return undefined;
	if (!(await access.files.stat(input, { signal }))) return input;
	try {
		return await access.files.readText(input, { signal });
	} catch (error) {
		signal?.throwIfAborted();
		console.error(chalk.yellow(`Warning: Could not read ${description} file ${input}: ${error}`));
		return input;
	}
}

async function loadContextFilesFromDir(
	access: ResourceAccessPort,
	dir: string,
	signal?: AbortSignal,
): Promise<Array<{ path: string; content: string }>> {
	const results = await Promise.all(
		(["CLAUDE.md", "AGENTS.md"] as const).map(async (filename) => {
			const filePath = access.paths.join(dir, filename);
			if (!(await access.files.stat(filePath, { signal }))) return undefined;
			try {
				return { path: filePath, content: await access.files.readText(filePath, { signal }) };
			} catch (error) {
				signal?.throwIfAborted();
				console.error(chalk.yellow(`Warning: Could not read ${filePath}: ${error}`));
				return undefined;
			}
		}),
	);
	return results.filter((file): file is { path: string; content: string } => file !== undefined);
}

export async function loadProjectContextFiles(
	access: ResourceAccessPort,
	cwd: string | undefined,
	agentDir: string,
	signal?: AbortSignal,
): Promise<Array<{ path: string; content: string }>> {
	if (cwd === undefined) return loadContextFilesFromDir(access, agentDir, signal);
	const ancestorDirs: string[] = [];
	let currentDir = access.paths.resolve(cwd);
	while (true) {
		ancestorDirs.unshift(currentDir);
		const parentDir = access.paths.dirname(currentDir);
		if (parentDir === currentDir) break;
		currentDir = parentDir;
	}
	const [globalFiles, ...ancestorResults] = await Promise.all([
		loadContextFilesFromDir(access, agentDir, signal),
		...ancestorDirs.map((dir) => loadContextFilesFromDir(access, dir, signal)),
	]);
	const files = [...globalFiles];
	const seen = new Set(files.map((file) => file.path));
	for (const contexts of ancestorResults) {
		for (const context of contexts) {
			if (seen.has(context.path)) continue;
			seen.add(context.path);
			files.push(context);
		}
	}
	return files;
}

export async function discoverPromptFile(
	access: ResourceAccessPort,
	cwd: string | undefined,
	agentDir: string,
	filename: string,
	signal?: AbortSignal,
): Promise<string | undefined> {
	if (cwd !== undefined) {
		const projectPath = access.paths.join(cwd, CONFIG_DIR_NAME, filename);
		if (await access.files.stat(projectPath, { signal })) return projectPath;
	}
	const globalPath = access.paths.join(agentDir, filename);
	return (await access.files.stat(globalPath, { signal })) ? globalPath : undefined;
}
