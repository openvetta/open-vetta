import { readJsonFile, writeJsonFile } from "@vetta-org/plugin-sdk";
import { runtime } from "./runtime";

const SETTINGS_PATH = "settings.json";

/** 结果数量的上下限：超过 5 个候选，挑选本身就成了负担。 */
export const RESULT_COUNT_MIN = 1;
export const RESULT_COUNT_MAX = 5;

/**
 * `direct`：点按钮就按「优化指引」直接改写。
 * `options`：先在舞台上从用户自己维护的几种优化方向里挑一个。
 */
export type OptimizeMode = "direct" | "options";

/** 选项优化里的一种优化方向，名称给人看，指引交给模型。 */
export interface OptimizePreset {
	readonly id: string;
	readonly name: string;
	readonly instruction: string;
}

export interface OptimizerSettings {
	readonly mode: OptimizeMode;
	/** 直接优化时附加给模型的要求，可以留空。 */
	readonly guidance: string;
	readonly presets: readonly OptimizePreset[];
	/** 用哪个模型优化；null 跟随宿主默认模型。 */
	readonly modelKey: string | null;
	/** 一次生成几个候选；1 时直接写回输入框，不弹出挑选。 */
	readonly resultCount: number;
	/** 把最近几轮对话一并发给模型，让它看懂草稿里「上面那个」指什么。 */
	readonly useConversation: boolean;
}

/** 首次使用时的选项：名称与指引都按当前语言给出，之后归用户自己改。 */
export function defaultSettings(t: (key: string) => string): OptimizerSettings {
	return {
		mode: "direct",
		guidance: "",
		presets: (["clear", "specific", "structured"] as const).map((key) => ({
			id: key,
			name: t(`preset.${key}.name`),
			instruction: t(`preset.${key}.instruction`),
		})),
		modelKey: null,
		resultCount: 1,
		useConversation: true,
	};
}

function clampCount(value: unknown): number {
	const count = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : RESULT_COUNT_MIN;
	return Math.min(RESULT_COUNT_MAX, Math.max(RESULT_COUNT_MIN, count));
}

function parsePresets(raw: unknown): OptimizePreset[] | null {
	if (!Array.isArray(raw)) return null;
	return raw.flatMap((entry) => {
		if (entry === null || typeof entry !== "object") return [];
		const { id, name, instruction } = entry as Record<string, unknown>;
		if (typeof id !== "string" || typeof name !== "string" || typeof instruction !== "string") return [];
		return [{ id, name, instruction }];
	});
}

/** 存档可能是旧版本或被手改过：认得的字段照用，其余回到默认值，不在界面上抛错。 */
export function parseSettings(raw: unknown, fallback: OptimizerSettings): OptimizerSettings {
	if (raw === null || typeof raw !== "object") return fallback;
	const value = raw as Record<string, unknown>;
	return {
		mode: value.mode === "options" ? "options" : "direct",
		guidance: typeof value.guidance === "string" ? value.guidance : fallback.guidance,
		presets: parsePresets(value.presets) ?? fallback.presets,
		modelKey: typeof value.modelKey === "string" && value.modelKey.length > 0 ? value.modelKey : null,
		resultCount: clampCount(value.resultCount),
		useConversation: typeof value.useConversation === "boolean" ? value.useConversation : fallback.useConversation,
	};
}

/** 能拿去优化的选项：名称或指引为空的半成品不出现在挑选里。 */
export function usablePresets(settings: OptimizerSettings): OptimizePreset[] {
	return settings.presets.filter((preset) => preset.name.trim() !== "" && preset.instruction.trim() !== "");
}

export async function loadSettings(): Promise<OptimizerSettings> {
	const { storage, i18n } = runtime();
	const fallback = defaultSettings((key) => i18n.t(key));
	try {
		return parseSettings(await readJsonFile<unknown>(storage, SETTINGS_PATH), fallback);
	} catch {
		return fallback;
	}
}

export async function saveSettings(settings: OptimizerSettings): Promise<void> {
	await writeJsonFile(runtime().storage, SETTINGS_PATH, settings);
}
