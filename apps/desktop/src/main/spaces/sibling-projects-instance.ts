import { readDesktopConfig } from "../config/desktop-config-store.js";
import { getAppLogger } from "../logger.js";
import type { ProjectRegistryEntry } from "./sibling-projects.js";
import { SiblingProjectsService } from "./sibling-projects-service.js";
import { getSpaceStore } from "./space-store-instance.js";

/** read 可能密集触发；项目列表最多陈旧这么久。 */
const CACHE_TTL_MS = 2_000;

const log = getAppLogger("spaces");

function createActiveProjectsReader(now: () => number = Date.now): () => Promise<readonly ProjectRegistryEntry[]> {
	let cached: { at: number; value: Promise<readonly ProjectRegistryEntry[]> } | undefined;
	return () => {
		const at = now();
		if (!cached || at - cached.at > CACHE_TTL_MS) {
			const value = readDesktopConfig().then((config) => config.projects.map(({ path, name }) => ({ path, name })));
			cached = { at, value };
			value.catch(() => {
				if (cached?.value === value) cached = undefined;
			});
		}
		return cached.value;
	};
}

let instance: SiblingProjectsService | undefined;

/** 进程内唯一的兄弟项目服务（ADR-0159）。 */
export function getSiblingProjectsService(): SiblingProjectsService {
	instance ??= new SiblingProjectsService({
		readActiveProjects: createActiveProjectsReader(),
		readSpaces: async () => (await getSpaceStore().read()).data,
		log,
	});
	return instance;
}
