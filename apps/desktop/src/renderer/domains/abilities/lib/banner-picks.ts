export const MAX_BANNER_ITEMS = 5;

/** FNV-1a：只用来得到一个稳定的次序，不涉及安全。 */
function rank(value: string): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < value.length; index += 1) {
		hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
	}
	return hash >>> 0;
}

/** 按 seed 挑出推荐项：同一个 seed 下，次序只取决于 id，与目录顺序和刷新次数无关。 */
export function pickBannerItems<T extends { id: string }>(items: readonly T[], seed: string): T[] {
	return items
		.map((item) => ({ item, order: rank(item.id + seed) }))
		.sort((a, b) => a.order - b.order || a.item.id.localeCompare(b.item.id))
		.slice(0, MAX_BANNER_ITEMS)
		.map(({ item }) => item);
}
