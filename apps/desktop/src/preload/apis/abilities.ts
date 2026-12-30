import type { IpcRenderer } from "electron";
import type { DesktopApi } from "../api.js";
import { onIpcEvent, onIpcVoidEvent } from "./helper.js";

export function createAbilitiesApi(ipc: IpcRenderer): Pick<DesktopApi, "abilities"> {
	return {
		abilities: {
			getLedger: () => ipc.invoke("vetta:abilities:get-ledger"),
			listLocalPresentations: () => ipc.invoke("vetta:abilities:list-local-presentations"),
			recordMcpInstall: (runtimeName, version, metadata) =>
				ipc.invoke("vetta:abilities:record-mcp-install", runtimeName, version, metadata),
			listOpenMarketplace: () => ipc.invoke("vetta:abilities:list-open-marketplace"),
			refreshOpenMarketplace: () => ipc.invoke("vetta:abilities:refresh-open-marketplace"),
			listOpenMarketplaces: () => ipc.invoke("vetta:abilities:list-open-marketplaces"),
			refreshOpenMarketplaces: () => ipc.invoke("vetta:abilities:refresh-open-marketplaces"),
			listMarketplaceSources: () => ipc.invoke("vetta:abilities:list-marketplace-sources"),
			addMarketplaceSource: (input) => ipc.invoke("vetta:abilities:add-marketplace-source", input),
			updateMarketplaceSource: (id, input) => ipc.invoke("vetta:abilities:update-marketplace-source", id, input),
			clearMarketplaceSourceCredential: (id) =>
				ipc.invoke("vetta:abilities:clear-marketplace-source-credential", id),
			removeMarketplaceSource: (id) => ipc.invoke("vetta:abilities:remove-marketplace-source", id),
			refreshMarketplaceSource: (id) => ipc.invoke("vetta:abilities:refresh-marketplace-source", id),
			onOpenMarketplacesUpdated: (handler) =>
				onIpcVoidEvent(ipc, "vetta:abilities:open-marketplaces-updated", handler),
			installOpenAbility: (type, slug, sourceId) =>
				ipc.invoke("vetta:abilities:install-open-ability", type, slug, sourceId),
			prepareOpenMcpAbility: (slug, sourceId) =>
				ipc.invoke("vetta:abilities:prepare-open-mcp-ability", slug, sourceId),
			onMcpRuntimeProgress: (handler) => onIpcEvent(ipc, "vetta:abilities:mcp-runtime-progress", handler),
			getOpenMcpSetupStatus: () => ipc.invoke("vetta:abilities:get-open-mcp-setup-status"),
			removeOpenMcpRuntime: (slug, sourceId) =>
				ipc.invoke("vetta:abilities:remove-open-mcp-runtime", slug, sourceId),
			inspectGitHub: (id, address) => ipc.invoke("vetta:abilities:inspect-github", id, address),
			onGitHubInspectionProgress: (handler) =>
				onIpcEvent(ipc, "vetta:abilities:github-inspection-progress", handler),
			disposeGitHubInspection: (id) => ipc.invoke("vetta:abilities:dispose-github-inspection", id),
			installFromGitHub: (id, key) => ipc.invoke("vetta:abilities:install-from-github", id, key),
			checkGitHubUpdates: (force) => ipc.invoke("vetta:abilities:check-github-updates", force),
			updateFromGitHub: (type, name) => ipc.invoke("vetta:abilities:update-from-github", type, name),
		},
	};
}
