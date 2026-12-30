import type { MarketplaceBlockEntry } from "../../../preload/api-types/abilities.js";
import { listPlugins, setPluginEnabled } from "../../plugins/plugin-catalog.js";
import { readAbilityLedger, setPluginLedgerBlock } from "../ability-ledger.js";
import { applyMarketplaceBlockList } from "./marketplace-blocklist.js";

export function applyMarketplaceBlockListInDesktop(sourceId: string, blocked: readonly MarketplaceBlockEntry[]): void {
	applyMarketplaceBlockList(sourceId, blocked, {
		readLedger: readAbilityLedger,
		setBlock: setPluginLedgerBlock,
		isEnabled: (pluginId) => listPlugins().some((plugin) => plugin.id === pluginId && plugin.enabled),
		disable: (pluginId) => void setPluginEnabled(pluginId, false),
	});
}
