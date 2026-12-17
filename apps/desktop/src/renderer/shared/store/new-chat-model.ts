import type { ModelsConfigData } from "@preload/api";

/** New chats use a fixed default when configured, otherwise they follow the session model. */
export function resolveNewChatModel(
	config: ModelsConfigData,
	currentModel: string | null,
	recentModel: string | null,
	composerModel: string | null = null,
): { key: string | null; unavailable: string | null } {
	const available = Object.entries(config.providers).flatMap(([provider, entry]) =>
		entry.disabled ? [] : (entry.models ?? []).map(({ id }) => `${provider}/${id}`),
	);
	if (composerModel && available.includes(composerModel)) return { key: composerModel, unavailable: null };
	const preferred = config.defaultModel ?? currentModel ?? recentModel;
	const key = [preferred, currentModel, recentModel].find(
		(model): model is string => model !== null && available.includes(model),
	);
	const removed = composerModel ?? preferred;
	return {
		key: key ?? available[0] ?? null,
		unavailable: removed && !available.includes(removed) ? removed : null,
	};
}
