import type { MediaProviderDescriptor } from "@vetta-org/capability-sdk";

export interface AudioMetadata {
	/** 内嵌标签标题，无则渲染端回退文件名 */
	title?: string;
	artist?: string;
	/** 内嵌封面（ID3 APIC / FLAC picture）的 DataURL，无封面为 undefined */
	coverDataUrl?: string;
}

/** 自定义图片服务下的一个模型；能力按模型标注，同一服务的模型能力可以不同。 */
export interface CustomImageModel {
	/** 发给上游的模型名，服务内唯一。 */
	id: string;
	supportsTextToImage: boolean;
	supportsImageToImage: boolean;
}

/** 自定义 OpenAI 兼容图片服务（ADR-0151）。渲染进程只看得到 `hasApiKey`，读不到 key 本身。 */
export interface CustomImageProviderSummary {
	id: string;
	name: string;
	baseUrl: string;
	models: readonly CustomImageModel[];
	hasApiKey: boolean;
}

export interface CustomImageProviderInput {
	/** 缺省表示新增。 */
	id?: string;
	name: string;
	baseUrl: string;
	models: readonly CustomImageModel[];
	/** 单向写入：新增必填，编辑留空表示沿用已存的 key。 */
	apiKey?: string;
}

/** 用尚未保存的表单拉取模型列表。 */
export interface CustomImageModelsRequest {
	/** 编辑已有服务时传入；`apiKey` 留空则用已存的 key，仅限 Base URL 主机未变。 */
	id?: string;
	baseUrl: string;
	apiKey?: string;
}

export interface FetchedImageModel {
	id: string;
	name?: string;
	ownedBy?: string;
}

/** 拉取失败的原因；渲染进程据此给出对应文案。 */
export type CustomImageModelsFailure =
	| { reason: "invalid-base-url" | "api-key-required" | "invalid-response" | "no-models" | "timeout" }
	/** 401/403 与 404/405/501 各有单独的说明，其余按 `http` 显示状态码。 */
	| { reason: "unauthorized" | "not-supported" | "http"; status: number }
	| { reason: "network"; detail: string };

export type CustomImageModelsResult =
	| { ok: true; models: FetchedImageModel[] }
	| ({ ok: false } & CustomImageModelsFailure);

export interface DesktopMediaApi {
	customImageProviders: {
		list(): Promise<CustomImageProviderSummary[]>;
		save(input: CustomImageProviderInput): Promise<CustomImageProviderSummary>;
		remove(id: string): Promise<void>;
		/** 请求 `GET {baseUrl}/models`；失败以结果返回，不抛错。 */
		fetchModels(request: CustomImageModelsRequest): Promise<CustomImageModelsResult>;
	};
	/** 列出当前已注册的媒体 Provider，供 Agent 设置页展示能力与选择。 */
	listProviders(): Promise<MediaProviderDescriptor[]>;
	/** 解析本地音频文件的内嵌元数据（主进程 music-metadata），解析失败返回空对象 */
	getAudioMetadata(filePath: string): Promise<AudioMetadata>;
}
