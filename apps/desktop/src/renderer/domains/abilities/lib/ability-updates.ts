import type { AbilityItem } from "../types";

/** 可以更新的扩展。套装没有自己的产物，它的更新就是成员的更新，不重复计。 */
export function listAbilityUpdates(items: readonly AbilityItem[]): AbilityItem[] {
	return items.filter((item) => item.type !== "bundle" && item.installed && !item.readonly && item.needsUpdate);
}
