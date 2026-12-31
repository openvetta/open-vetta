const ROWS = 3;
const MAX_COLUMNS = 7;

/** FNV-1a：只用来得到一个稳定的次序，不涉及安全。 */
function rank(value: string): number {
	let hash = 0x811c9dc5;
	for (let index = 0; index < value.length; index += 1) {
		hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
	}
	return hash >>> 0;
}

/**
 * 把能力排成图标墙的三行，每行一样多，凑不满的零头不显示。
 * 没有自带图标的能力只会显示成同一个默认图，不上墙。
 * 同一个 seed 下，次序只取决于 id，与目录顺序和刷新次数无关。
 */
export function bannerRows<T extends { id: string; icon?: string }>(items: readonly T[], seed: string): T[][] {
	const ranked = items
		.filter((item) => item.icon)
		.map((item) => ({ item, order: rank(item.id + seed) }))
		.sort((a, b) => a.order - b.order || a.item.id.localeCompare(b.item.id))
		.map(({ item }) => item);
	const columns = Math.min(MAX_COLUMNS, Math.floor(ranked.length / ROWS));
	if (columns === 0) return [];
	return Array.from({ length: ROWS }, (_, row) => ranked.slice(row * columns, (row + 1) * columns));
}
