function normalizePath(value: string): string {
	const normalized = value.replace(/\\/g, "/").replace(/\/+$/, "");
	return /^[A-Za-z]:\//.test(normalized) ? normalized.toLowerCase() : normalized;
}

/**
 * 从拖入某个文件夹的路径里挑出真正需要移动的：已经在那里的、文件夹拖进自己里面的不动；
 * 所在文件夹也一起被选中的跟着文件夹走，不单独移动。
 */
export function selectMovablePaths(paths: readonly string[], destinationDirectory: string): string[] {
	const destination = normalizePath(destinationDirectory);
	const sources = paths.map((path) => ({ path, key: normalizePath(path) }));
	return sources
		.filter(({ key }) => {
			if (key.slice(0, key.lastIndexOf("/")) === destination) return false;
			if (destination === key || destination.startsWith(`${key}/`)) return false;
			return !sources.some((other) => key.startsWith(`${other.key}/`));
		})
		.map(({ path }) => path);
}

export function isProjectInternalDrop(paths: readonly string[], rootDirectory: string): boolean {
	if (paths.length === 0) return false;
	const root = normalizePath(rootDirectory);
	if (!root) return false;
	return paths.every((path) => {
		const candidate = normalizePath(path);
		return candidate === root || candidate.startsWith(`${root}/`);
	});
}
