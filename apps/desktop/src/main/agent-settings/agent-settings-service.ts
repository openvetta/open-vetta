import type {
	AgentExperimentalSettings,
	AgentExperimentalSettingsUpdate,
	ImageGenerationSettings,
	ImageGenerationSettingsUpdate,
} from "@vetta-org/capability-sdk";
import {
	type DesktopConfig,
	type DesktopConfigUpdater,
	type ImageGenerationConfig,
	normalizeExperimental,
	normalizeImageGeneration,
	readDesktopConfig,
	updateDesktopConfig,
} from "../config/desktop-config-store.js";

type ImageRouteMode = "textToImage" | "imageToImage";

/**
 * 把一侧（文生图/图生图）的部分更新合并进当前图片偏好。
 *
 * 「由 Agent 选择」与固定 Provider/Model 是同一选择器的三种互斥状态：显式选固定偏好或模型时
 * 退出由 Agent 选择，反之丢弃固定偏好；其余字段只在本次显式给出时才改。
 */
function mergeImageRouteUpdate(
	target: ImageGenerationConfig,
	mode: ImageRouteMode,
	input: ImageGenerationSettingsUpdate,
): void {
	const providerKey = `${mode}ProviderId` as const;
	const modelKey = `${mode}ModelId` as const;
	const choiceKey = `${mode}ModelChoice` as const;
	const choice = input[choiceKey];
	const providerId = input[providerKey];
	const modelId = input[modelKey];

	if (choice === true) {
		target[choiceKey] = true;
		delete target[providerKey];
		delete target[modelKey];
	} else if (choice === false || choice === null) {
		delete target[choiceKey];
	}
	if (providerId === null) {
		delete target[providerKey];
		// 沿用原规则：清掉 Provider 时未同时给模型，就一并清掉旧模型。
		delete target[modelKey];
	} else if (providerId !== undefined) {
		target[providerKey] = providerId;
		delete target[choiceKey];
		if (modelId === undefined) delete target[modelKey];
	}
	if (modelId === null) {
		delete target[modelKey];
	} else if (modelId !== undefined) {
		target[modelKey] = modelId;
		delete target[choiceKey];
	}
}

export interface AgentSettingsServiceOptions {
	readonly readConfig: () => Promise<DesktopConfig>;
	readonly updateConfig: (update: DesktopConfigUpdater) => Promise<DesktopConfig>;
}

function normalizeAgentExperimentalSettings(value: unknown): AgentExperimentalSettings {
	const settings = normalizeExperimental(value);
	return {
		vettaCli: settings.vettaCli ?? true,
		promptPrediction: settings.promptPrediction ?? false,
		agentSkills: settings.agentSkills ?? true,
		swarm: settings.swarm ?? false,
	};
}

export class AgentSettingsService {
	constructor(private readonly options: AgentSettingsServiceOptions) {}

	async getExperimental(): Promise<AgentExperimentalSettings> {
		const config = await this.options.readConfig();
		return normalizeAgentExperimentalSettings(config.experimental);
	}

	async setExperimental(input: AgentExperimentalSettingsUpdate): Promise<AgentExperimentalSettings> {
		const config = await this.options.updateConfig((current) => ({
			...current,
			experimental: normalizeAgentExperimentalSettings({ ...current.experimental, ...input }),
		}));
		return normalizeAgentExperimentalSettings(config.experimental);
	}

	async getImageGeneration(): Promise<ImageGenerationSettings> {
		const config = await this.options.readConfig();
		return normalizeImageGeneration(config.imageGeneration);
	}

	async setImageGeneration(input: ImageGenerationSettingsUpdate): Promise<ImageGenerationSettings> {
		const config = await this.options.updateConfig((current) => {
			const imageGeneration: ImageGenerationConfig = normalizeImageGeneration(current.imageGeneration);
			mergeImageRouteUpdate(imageGeneration, "textToImage", input);
			mergeImageRouteUpdate(imageGeneration, "imageToImage", input);
			return { ...current, imageGeneration: normalizeImageGeneration(imageGeneration) };
		});
		return normalizeImageGeneration(config.imageGeneration);
	}
}

let desktopAgentSettingsService: AgentSettingsService | undefined;

export function getDesktopAgentSettingsService(): AgentSettingsService {
	desktopAgentSettingsService ??= new AgentSettingsService({
		readConfig: readDesktopConfig,
		updateConfig: updateDesktopConfig,
	});
	return desktopAgentSettingsService;
}
