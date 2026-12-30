import type { IpcRenderer, IpcRendererEvent, WebUtils } from "electron";
import {
	PERSIST_IMAGE_FILES_CHANNEL,
	PERSIST_PASTED_TEXT_CHANNEL,
	STAGE_LOCAL_ATTACHMENTS_CHANNEL,
} from "../../shared/image-cache.js";
import { PROJECTS_CHANNELS } from "../../shared/projects-ipc.js";
import type { DesktopApi } from "../api.js";
import type { DesktopThemeChangeRequest } from "../api-types/theme.js";
import {
	FS_NEEDS_PREVIEW_CONSENT_CHANNEL,
	FS_READ_TEXT_PREVIEW_CHANNEL,
	FS_REQUEST_PREVIEW_CONSENT_CHANNEL,
} from "../fs-types.js";
import { onIpcEvent, onIpcVoidEvent } from "./helper.js";

export function createSystemApi(
	ipc: IpcRenderer,
	webUtils: WebUtils,
): Pick<
	DesktopApi,
	| "dialog"
	| "theme"
	| "fs"
	| "skills"
	| "config"
	| "knowledge"
	| "models"
	| "mcp"
	| "media"
	| "runtimes"
	| "settings"
	| "shell"
	| "clipboard"
	| "window"
	| "sponsors"
	| "updater"
	| "tray"
	| "debug"
	| "diagnostics"
	| "permissions"
> {
	return {
		dialog: {
			selectFolder: () => ipc.invoke("vetta:dialog:select-folder"),
			selectFolders: () => ipc.invoke("vetta:dialog:select-folders"),
			selectImages: () => ipc.invoke("vetta:dialog:select-images"),
			selectFiles: (defaultPath) => ipc.invoke("vetta:dialog:select-files", defaultPath),
			selectFile: (options) => ipc.invoke("vetta:dialog:select-file", options),
			openFileContents: (options) => ipc.invoke("vetta:dialog:open-file-contents", options),
			saveHtml: (defaultFileName, content) => ipc.invoke("vetta:dialog:save-html", defaultFileName, content),
			saveData: (defaultFileName, content, encoding, options) =>
				ipc.invoke("vetta:dialog:save-data", defaultFileName, content, encoding, options),
			saveCopy: (sourcePath, options) => ipc.invoke("vetta:dialog:save-copy", sourcePath, options),
			persistImages: (sessionId, images) => ipc.invoke("vetta:dialog:persist-images", sessionId, images),
			persistImageFiles: async (sessionId, files) => {
				const images = await Promise.all(
					files.map(async (file) => {
						const path = webUtils.getPathForFile(file);
						return {
							id: crypto.randomUUID(),
							mimeType: file.type || "image/png",
							source: path
								? ({ kind: "file-path", path } as const)
								: ({ kind: "bytes", data: await file.arrayBuffer() } as const),
						};
					}),
				);
				return ipc.invoke(PERSIST_IMAGE_FILES_CHANNEL, sessionId, images);
			},
			persistPastedText: (sessionId, id, text) => ipc.invoke(PERSIST_PASTED_TEXT_CHANNEL, sessionId, id, text),
			stageLocalAttachments: (sessionId, paths) =>
				ipc.invoke(STAGE_LOCAL_ATTACHMENTS_CHANNEL, sessionId, [...paths]),
		},
		theme: {
			set: (mode) => ipc.invoke("vetta:theme:set", mode),
			getNative: () => ipc.invoke("vetta:theme:get-native"),
			onNativeChanged: (handler) => onIpcEvent(ipc, "vetta:theme:native-changed", handler),
			onModeRequested: (handler) => onIpcEvent(ipc, "vetta:theme:mode-requested", handler),
			onChangeRequested: (handler) => {
				const listener = (_event: IpcRendererEvent, data: unknown) => {
					const request = data as {
						requestId?: unknown;
						mode?: unknown;
						themeId?: unknown;
					};
					if (typeof request.requestId !== "string") return;
					const changeRequest: DesktopThemeChangeRequest = {};
					if (request.mode === "light" || request.mode === "dark" || request.mode === "auto") {
						changeRequest.mode = request.mode;
					}
					if (typeof request.themeId === "string") {
						changeRequest.themeId = request.themeId;
					}
					void Promise.resolve(handler(changeRequest)).then(
						(state) => ipc.send("vetta:theme:change-response", { requestId: request.requestId, state }),
						(error: unknown) =>
							ipc.send("vetta:theme:change-response", {
								requestId: request.requestId,
								error: error instanceof Error ? error.message : String(error),
							}),
					);
				};
				ipc.on("vetta:theme:change-requested", listener);
				return () => ipc.removeListener("vetta:theme:change-requested", listener);
			},
			onStateRequested: (handler) => {
				const listener = (_event: IpcRendererEvent, data: unknown) => {
					const request = data as { requestId?: unknown };
					if (typeof request.requestId !== "string") return;
					void Promise.resolve(handler()).then(
						(state) => ipc.send("vetta:theme:state-response", { requestId: request.requestId, state }),
						(error: unknown) =>
							ipc.send("vetta:theme:state-response", {
								requestId: request.requestId,
								error: error instanceof Error ? error.message : String(error),
							}),
					);
				};
				ipc.on("vetta:theme:state-requested", listener);
				return () => ipc.removeListener("vetta:theme:state-requested", listener);
			},
			onHelpRequested: (handler) => {
				const listener = (_event: IpcRendererEvent, data: unknown) => {
					const request = data as { requestId?: unknown };
					if (typeof request.requestId !== "string") return;
					void Promise.resolve(handler()).then(
						(help) => ipc.send("vetta:theme:help-response", { requestId: request.requestId, help }),
						(error: unknown) =>
							ipc.send("vetta:theme:help-response", {
								requestId: request.requestId,
								error: error instanceof Error ? error.message : String(error),
							}),
					);
				};
				ipc.on("vetta:theme:help-requested", listener);
				return () => ipc.removeListener("vetta:theme:help-requested", listener);
			},
		},
		fs: {
			readDir: (dirPath) => ipc.invoke("vetta:fs:read-dir", dirPath),
			readFile: (filePath) => ipc.invoke("vetta:fs:read-file", filePath),
			readTextPreviewFile: (filePath) => ipc.invoke(FS_READ_TEXT_PREVIEW_CHANNEL, filePath),
			needsPreviewConsent: (filePath) => ipc.invoke(FS_NEEDS_PREVIEW_CONSENT_CHANNEL, filePath),
			requestPreviewConsent: (filePath) => ipc.invoke(FS_REQUEST_PREVIEW_CONSENT_CHANNEL, filePath),
			readEditableTextFile: (filePath) => ipc.invoke("vetta:fs:read-editable-text", filePath),
			saveEditableTextFile: (filePath, content, options) =>
				ipc.invoke("vetta:fs:save-editable-text", filePath, content, options),
			writeFile: (filePath, content, encoding) =>
				ipc.invoke("vetta:fs:write-file", filePath, content, encoding ?? "utf8"),
			stat: (filePath) => ipc.invoke("vetta:fs:stat", filePath),
			rename: (oldPath, newPath) => ipc.invoke("vetta:fs:rename", oldPath, newPath),
			delete: (targetPath) => ipc.invoke("vetta:fs:delete", targetPath),
			move: (sourcePath, destDir) => ipc.invoke("vetta:fs:move", sourcePath, destDir),
			prepareDrop: (files, destinationDirectory) => {
				const sourcePaths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean);
				return ipc.invoke("vetta:file-transfer:prepare-drop", sourcePaths, destinationDirectory);
			},
			prepareTransfer: (sourcePaths, destinationDirectory) =>
				ipc.invoke("vetta:file-transfer:prepare-drop", [...sourcePaths], destinationDirectory),
			commitDrop: (planId, action, conflictPolicy) =>
				ipc.invoke("vetta:file-transfer:commit-drop", planId, action, conflictPolicy),
			cancelDrop: (planId) => ipc.invoke("vetta:file-transfer:cancel-drop", planId),
			startDrag: (paths) => ipc.send("vetta:file-transfer:start-drag", [...paths]),
			cacheDragIcon: (path, pngDataUrl) => ipc.send("vetta:file-transfer:cache-drag-icon", path, pngDataUrl),
			createEntry: (parentDirectory, name, kind) => ipc.invoke("vetta:fs:create-entry", parentDirectory, name, kind),
			createDirectory: (dirPath) => ipc.invoke("vetta:fs:create-directory", dirPath),
			listSubDirs: (dirPath) => ipc.invoke("vetta:fs:list-sub-dirs", dirPath),
			listFilesRecursive: (rootPath, options) =>
				ipc.invoke(
					"vetta:fs:list-files-recursive",
					rootPath,
					options?.includeDirectories ? { includeDirectories: true } : undefined,
				),
			watchDir: (dirPath) => ipc.invoke("vetta:fs:watch-dir", dirPath),
			unwatchDir: (dirPath) => ipc.invoke("vetta:fs:unwatch-dir", dirPath),
			onDirChanged: (handler) => onIpcEvent(ipc, "vetta:fs:dir-changed", handler),
			pathForFile: (file) => webUtils.getPathForFile(file),
		},
		skills: {
			list: (cwd) => ipc.invoke("vetta:skills:list", cwd),
			installFromMarketSlug: (type, slug) => ipc.invoke("vetta:skills:install-from-market-slug", type, slug),
			importCustom: (archiveBuffer) => ipc.invoke("vetta:skills:import-custom", archiveBuffer),
			uninstall: (name, type) => ipc.invoke("vetta:skills:uninstall", name, type),
			toggle: (name) => ipc.invoke("vetta:skills:toggle", name),
			getMarketManifest: () => ipc.invoke("vetta:skills:get-market-manifest"),
			getSkillMdPath: (name, type) => ipc.invoke("vetta:skills:get-skill-md-path", name, type),
			readSwarm: (name) => ipc.invoke("vetta:skills:swarm:read", name),
			previewSwarmWrite: (request) => ipc.invoke("vetta:skills:swarm:preview", request),
			createSwarm: (input) => ipc.invoke("vetta:skills:swarm:create", input),
			updateSwarm: (input) => ipc.invoke("vetta:skills:swarm:update", input),
			convertSwarmToRegular: (name) => ipc.invoke("vetta:skills:swarm:convert-to-regular", name),
			convertRegularToSwarm: (name) => ipc.invoke("vetta:skills:swarm:convert-from-regular", name),
			onChanged: (handler) => onIpcVoidEvent(ipc, "vetta:skills:changed", handler),
		},
		config: {
			get: () => ipc.invoke("vetta:config:get"),
			set: (config) => ipc.invoke("vetta:config:set", config),
			checkSandboxDirectory: (path) => ipc.invoke("vetta:config:check-sandbox-directory", path),
			recheckSandbox: () => ipc.invoke("vetta:config:recheck-sandbox"),
			onShortcutsChanged: (handler) => onIpcEvent(ipc, "vetta:shortcuts:changed", handler),
			onProjectsChanged: (handler) => onIpcVoidEvent(ipc, PROJECTS_CHANNELS.CHANGED, handler),
		},
		knowledge: {
			scanNow: () => ipc.invoke("vetta:kb:scan-now"),
			retryFailed: () => ipc.invoke("vetta:kb:retry-failed"),
			reload: () => ipc.invoke("vetta:kb:reload"),
			list: () => ipc.invoke("vetta:kb:list"),
			listDir: (kbId, relPath) => ipc.invoke("vetta:kb:list-dir", kbId, relPath),
			fileStatuses: () => ipc.invoke("vetta:kb:statuses"),
			addFiles: (kbId, sourcePaths, move) => ipc.invoke("vetta:kb:add-files", kbId, sourcePaths, move),
			deleteEntry: (kbId, relPath) => ipc.invoke("vetta:kb:delete-entry", kbId, relPath),
			renameEntry: (kbId, relPath, newName) => ipc.invoke("vetta:kb:rename-entry", kbId, relPath, newName),
			create: (name) => ipc.invoke("vetta:kb:create", name),
			delete: (name) => ipc.invoke("vetta:kb:delete", name),
			rename: (oldName, newName) => ipc.invoke("vetta:kb:rename", oldName, newName),
			clearWiki: () => ipc.invoke("vetta:kb:clear-wiki"),
			clearRecords: () => ipc.invoke("vetta:kb:clear-records"),
			deleteWiki: (kbId, relPaths) => ipc.invoke("vetta:kb:delete-wiki", kbId, relPaths),
			isProcessing: () => ipc.invoke("vetta:kb:is-processing"),
			onProcessingChanged: (handler) => onIpcEvent(ipc, "vetta:kb:processing-changed", handler),
			onStatusesChanged: (handler) => onIpcEvent(ipc, "vetta:kb:statuses-changed", handler),
		},
		models: {
			get: () => ipc.invoke("vetta:models:get"),
			set: (config) => ipc.invoke("vetta:models:set", config),
			getDiagnostics: () => ipc.invoke("vetta:models:get-diagnostics"),
			copyApiKey: (providerId) => ipc.invoke("vetta:models:copy-api-key", providerId),
			listPresets: () => ipc.invoke("vetta:models:list-presets"),
			takeMagpieHandoverNotice: () => ipc.invoke("vetta:models:take-magpie-handover-notice"),
			refreshPresetModels: (providerId, apiKey, baseUrl) =>
				ipc.invoke("vetta:models:refresh-preset-models", providerId, apiKey, baseUrl),
			refreshPresetCatalog: () => ipc.invoke("vetta:models:refresh-preset-catalog"),
			onPresetsUpdated: (handler) => onIpcVoidEvent(ipc, "vetta:models:presets-updated", handler),
			probe: (ref) => ipc.invoke("vetta:models:probe", ref),
			fetchProviderModels: (providerName) => ipc.invoke("vetta:models:fetch-provider-models", providerName),
			lookupModelMetadata: (modelId) => ipc.invoke("vetta:models:lookup-model-metadata", modelId),
			onChanged: (handler) => onIpcEvent(ipc, "vetta:models:changed", handler),
		},
		mcp: {
			listTools: (serverName, cwd) => ipc.invoke("vetta:mcp:list-tools", serverName, cwd),
			listReferenceable: (cwd) => ipc.invoke("vetta:mcp:list-referenceable", cwd),
			get: () => ipc.invoke("vetta:mcp:get"),
			set: (config) => ipc.invoke("vetta:mcp:set", config),
			login: (serverName, options) => ipc.invoke("vetta:mcp:login", serverName, options),
			logout: (serverName) => ipc.invoke("vetta:mcp:logout", serverName),
			hasAuth: (serverName) => ipc.invoke("vetta:mcp:has-auth", serverName),
			authStatus: (serverNames) => ipc.invoke("vetta:mcp:auth-status", serverNames),
			getSetupLoginStatus: (serverName) => ipc.invoke("vetta:mcp:get-setup-login-status", serverName),
			startSetupLogin: (serverName, requestId) => ipc.invoke("vetta:mcp:start-setup-login", serverName, requestId),
			cancelSetupLogin: (requestId) => ipc.invoke("vetta:mcp:cancel-setup-login", requestId),
			clearSetupLogin: (serverName) => ipc.invoke("vetta:mcp:clear-setup-login", serverName),
		},
		media: {
			listProviders: () => ipc.invoke("vetta:media:list-providers"),
			customImageProviders: {
				list: () => ipc.invoke("vetta:media:custom-image-providers:list"),
				save: (input) => ipc.invoke("vetta:media:custom-image-providers:save", input),
				remove: (id) => ipc.invoke("vetta:media:custom-image-providers:remove", id),
				fetchModels: (request) => ipc.invoke("vetta:media:custom-image-providers:fetch-models", request),
			},
			getAudioMetadata: (filePath) => ipc.invoke("vetta:media:audio-metadata", filePath),
		},
		runtimes: {
			getStatus: () => ipc.invoke("vetta:runtimes:get-status"),
			reinstall: (type) => ipc.invoke("vetta:runtimes:reinstall", type),
			redetect: () => ipc.invoke("vetta:runtimes:redetect"),
			installGit: () => ipc.invoke("vetta:runtimes:install-git"),
			listShellCandidates: () => ipc.invoke("vetta:runtimes:list-shell-candidates"),
			probeShellVersions: (paths) => ipc.invoke("vetta:runtimes:probe-shell-versions", paths),
			getShellPath: () => ipc.invoke("vetta:runtimes:get-shell-path"),
			setShellPath: (path) => ipc.invoke("vetta:runtimes:set-shell-path", path),
		},
		settings: {
			getModelTransport: () => ipc.invoke("vetta:settings:get-model-transport"),
			setModelTransport: (transport) => ipc.invoke("vetta:settings:set-model-transport", transport),
		},
		shell: {
			showInFolder: (fullPath) => ipc.invoke("vetta:shell:show-in-folder", fullPath),
			showItemInFolder: (fullPath) => ipc.invoke("vetta:shell:show-item-in-folder", fullPath),
			openExternal: (url) => ipc.invoke("vetta:shell:open-external", url),
		},
		clipboard: {
			writeImage: (dataUrl) => ipc.invoke("vetta:clipboard:write-image", dataUrl),
			writeUserMessage: (request) => ipc.invoke("vetta:clipboard:write-user-message", request),
			pasteUserMessage: (sessionId) => ipc.invoke("vetta:clipboard:paste-user-message", sessionId),
		},
		window: {
			minimize: () => ipc.invoke("vetta:window:minimize"),
			maximize: () => ipc.invoke("vetta:window:maximize"),
			close: () => ipc.invoke("vetta:window:close"),
			isMaximized: () => ipc.invoke("vetta:window:is-maximized"),
			onMaximizedChanged: (handler) => onIpcEvent(ipc, "vetta:window:maximized-changed", handler),
			toggleAlwaysOnTop: () => ipc.invoke("vetta:window:toggle-always-on-top"),
			isAlwaysOnTop: () => ipc.invoke("vetta:window:is-always-on-top"),
			captureRegion: (rect, defaultFileName) => ipc.invoke("vetta:window:capture-region", rect, defaultFileName),
		},
		sponsors: {
			list: () => ipc.invoke("vetta:sponsors:list"),
			onChanged: (handler) => onIpcVoidEvent(ipc, "vetta:sponsors:changed", handler),
		},
		updater: {
			check: () => ipc.invoke("vetta:updater:check"),
			sync: () => ipc.invoke("vetta:updater:sync"),
			getState: () => ipc.invoke("vetta:updater:get-state"),
			getCurrentVersion: () => ipc.invoke("vetta:updater:get-current-version"),
			getCurrentReleaseNote: () => ipc.invoke("vetta:updater:get-current-release-note"),
			download: () => ipc.invoke("vetta:updater:download"),
			install: () => ipc.invoke("vetta:updater:install"),
			dismiss: () => ipc.invoke("vetta:updater:dismiss"),
			cancel: () => ipc.invoke("vetta:updater:cancel"),
			onStateChanged: (handler) => onIpcEvent(ipc, "vetta:updater:state", handler),
		},
		tray: {
			setQuitBehavior: (hideToTray) => ipc.invoke("vetta:tray:set-quit-behavior", hideToTray),
			getQuitBehavior: () => ipc.invoke("vetta:tray:get-quit-behavior"),
			setTooltip: (text) => ipc.invoke("vetta:tray:set-tooltip", text),
		},
		debug: {
			parseToolCalls: (sessionPath) => ipc.invoke("vetta:debug:parse-tool-calls", sessionPath),
			listRequestFiles: (projectName, sessionId) =>
				ipc.invoke("vetta:debug:list-request-files", projectName, sessionId),
			clearDebugDir: () => ipc.invoke("vetta:debug:clear-debug-dir"),
		},
		diagnostics: {
			exportDiagnosticsPackage: (options) => ipc.invoke("vetta:diagnostics:export", options),
			getLogDir: () => ipc.invoke("vetta:diagnostics:get-log-dir"),
		},
		permissions: {
			checkAll: () => ipc.invoke("vetta:permissions:check-all"),
			openPane: (kind) => ipc.invoke("vetta:permissions:open-pane", kind),
		},
	};
}
