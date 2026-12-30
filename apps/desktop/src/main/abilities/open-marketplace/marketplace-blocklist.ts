import type { AbilityBlock, AbilityLedger, MarketplaceBlockEntry } from "../../../preload/api-types/abilities.js";

export interface MarketplaceBlockListDependencies {
	readLedger(): AbilityLedger;
	/** `undefined` lifts the block. */
	setBlock(pluginId: string, block: AbilityBlock | undefined): void;
	isEnabled(pluginId: string): boolean;
	disable(pluginId: string): void;
}

function installedFrom(ledger: AbilityLedger, sourceId: string) {
	return Object.entries(ledger).flatMap(([key, entry]) =>
		key.startsWith("plugin:") && entry.origin?.kind === "github-marketplace" && entry.origin.sourceId === sourceId
			? [{ pluginId: key.slice("plugin:".length), entry }]
			: [],
	);
}

export function hasPluginsFromSource(ledger: AbilityLedger, sourceId: string): boolean {
	return installedFrom(ledger, sourceId).length > 0;
}

/**
 * Turns off installed plugins their index has blocked. Only plugins installed from that same source
 * are touched: another author may use the id elsewhere. A lifted block leaves the plugin off, because
 * turning code back on is the user's decision.
 */
export function applyMarketplaceBlockList(
	sourceId: string,
	blocked: readonly MarketplaceBlockEntry[],
	dependencies: MarketplaceBlockListDependencies,
): void {
	for (const { pluginId, entry } of installedFrom(dependencies.readLedger(), sourceId)) {
		const match = blocked.find(
			(item) => item.slug === pluginId && (!item.versions || item.versions.includes(entry.version)),
		);
		if (!match) {
			if (entry.blocked) dependencies.setBlock(pluginId, undefined);
			continue;
		}
		const block: AbilityBlock = match.reason ? { reason: match.reason } : {};
		if (JSON.stringify(entry.blocked) !== JSON.stringify(block)) dependencies.setBlock(pluginId, block);
		if (dependencies.isEnabled(pluginId)) dependencies.disable(pluginId);
	}
}
