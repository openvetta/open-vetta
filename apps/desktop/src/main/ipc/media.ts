import type { MediaProviderDescriptor } from "@vetta-org/capability-sdk";
import { ipcMain } from "electron";
import { parseFile } from "music-metadata";
import type {
	AudioMetadata,
	CustomImageModel,
	CustomImageModelsRequest,
	CustomImageModelsResult,
	CustomImageProviderInput,
	CustomImageProviderSummary,
} from "../../preload/api-types/media.js";
import { getDesktopMediaRuntime } from "../capabilities/media-providers.js";
import { assertPathReadableForPreview } from "./fs.js";

const CHANNELS = {
	LIST_PROVIDERS: "vetta:media:list-providers",
	AUDIO_METADATA: "vetta:media:audio-metadata",
	CUSTOM_PROVIDERS_LIST: "vetta:media:custom-image-providers:list",
	CUSTOM_PROVIDERS_SAVE: "vetta:media:custom-image-providers:save",
	CUSTOM_PROVIDERS_REMOVE: "vetta:media:custom-image-providers:remove",
	CUSTOM_PROVIDERS_FETCH_MODELS: "vetta:media:custom-image-providers:fetch-models",
} as const;

function parseCustomImageModel(value: unknown): CustomImageModel {
	if (typeof value !== "object" || value === null) throw new Error("Invalid custom image model");
	const raw = value as Record<string, unknown>;
	if (typeof raw.id !== "string") throw new Error("Invalid custom image model");
	return {
		id: raw.id,
		supportsTextToImage: raw.supportsTextToImage === true,
		supportsImageToImage: raw.supportsImageToImage === true,
	};
}

function parseCustomImageModelsRequest(value: unknown): CustomImageModelsRequest {
	if (typeof value !== "object" || value === null) throw new Error("Invalid image models request");
	const raw = value as Record<string, unknown>;
	if (typeof raw.baseUrl !== "string") throw new Error("Invalid image models request");
	return {
		...(typeof raw.id === "string" ? { id: raw.id } : {}),
		baseUrl: raw.baseUrl,
		...(typeof raw.apiKey === "string" ? { apiKey: raw.apiKey } : {}),
	};
}

function parseCustomImageProviderInput(value: unknown): CustomImageProviderInput {
	if (typeof value !== "object" || value === null) throw new Error("Invalid custom image provider");
	const raw = value as Record<string, unknown>;
	if (typeof raw.name !== "string" || typeof raw.baseUrl !== "string" || !Array.isArray(raw.models)) {
		throw new Error("Invalid custom image provider");
	}
	return {
		...(typeof raw.id === "string" ? { id: raw.id } : {}),
		name: raw.name,
		baseUrl: raw.baseUrl,
		models: raw.models.map(parseCustomImageModel),
		...(typeof raw.apiKey === "string" ? { apiKey: raw.apiKey } : {}),
	};
}

/**
 * 音频元数据解析（黑胶播放器，见 CONTEXT.md「黑胶播放器」）：
 * 内嵌封面（ID3 APIC / FLAC picture）+ 标题/艺术家。在主进程解析，
 * 渲染进程只拿到一张小封面 DataURL 而非整个音频文件。
 */
export function registerMediaIpc(): () => void {
	ipcMain.handle(CHANNELS.LIST_PROVIDERS, (): MediaProviderDescriptor[] => {
		try {
			return getDesktopMediaRuntime().providers.listProviders();
		} catch {
			return [];
		}
	});
	ipcMain.handle(CHANNELS.CUSTOM_PROVIDERS_LIST, (): CustomImageProviderSummary[] => {
		try {
			return getDesktopMediaRuntime().customImageProviders.list();
		} catch {
			return [];
		}
	});
	ipcMain.handle(CHANNELS.CUSTOM_PROVIDERS_SAVE, (_event, input: unknown): CustomImageProviderSummary => {
		return getDesktopMediaRuntime().customImageProviders.save(parseCustomImageProviderInput(input));
	});
	ipcMain.handle(CHANNELS.CUSTOM_PROVIDERS_REMOVE, (_event, id: unknown): void => {
		if (typeof id !== "string" || id.length === 0) throw new Error("Invalid id");
		getDesktopMediaRuntime().customImageProviders.remove(id);
	});
	ipcMain.handle(
		CHANNELS.CUSTOM_PROVIDERS_FETCH_MODELS,
		(_event, request: unknown): Promise<CustomImageModelsResult> =>
			getDesktopMediaRuntime().customImageProviders.fetchModels(parseCustomImageModelsRequest(request)),
	);
	ipcMain.handle(CHANNELS.AUDIO_METADATA, async (_event, filePath: unknown): Promise<AudioMetadata> => {
		if (typeof filePath !== "string" || filePath.trim().length === 0) {
			throw new Error("Invalid filePath");
		}
		assertPathReadableForPreview(filePath);
		try {
			// duration 留给 <audio> 元素自己上报，跳过可避免部分格式的全文件扫描
			const metadata = await parseFile(filePath, { duration: false });
			const picture = metadata.common.picture?.[0];
			return {
				title: metadata.common.title ?? undefined,
				artist: metadata.common.artist ?? undefined,
				coverDataUrl: picture
					? `data:${picture.format};base64,${Buffer.from(picture.data).toString("base64")}`
					: undefined,
			};
		} catch {
			// 解析失败不阻断播放：渲染端降级为纯 CSS 盘面 + 文件名
			return {};
		}
	});

	return () => {
		ipcMain.removeHandler(CHANNELS.LIST_PROVIDERS);
		ipcMain.removeHandler(CHANNELS.AUDIO_METADATA);
		ipcMain.removeHandler(CHANNELS.CUSTOM_PROVIDERS_LIST);
		ipcMain.removeHandler(CHANNELS.CUSTOM_PROVIDERS_SAVE);
		ipcMain.removeHandler(CHANNELS.CUSTOM_PROVIDERS_REMOVE);
		ipcMain.removeHandler(CHANNELS.CUSTOM_PROVIDERS_FETCH_MODELS);
	};
}
