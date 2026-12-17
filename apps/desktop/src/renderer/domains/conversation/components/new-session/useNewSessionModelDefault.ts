import { activeSessionAtom, SELECTED_MODEL_STORAGE_KEY, selectedModelAtom } from "@shared/store/atoms";
import { localModelsConfigAtom } from "@shared/store/model-catalog-atoms";
import { resolveNewChatModel } from "@shared/store/new-chat-model";
import { showToast } from "@shared/store/toast-atoms";
import { useAtomValue, useStore } from "jotai";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

/** Resolve the initial selection once, leaving any later choice in the composer to the user. */
export function useNewSessionModelDefault(enabled: boolean): void {
	const config = useAtomValue(localModelsConfigAtom);
	const store = useStore();
	const { t } = useTranslation("settings");
	const applied = useRef(false);
	const previousModel = useRef(store.get(activeSessionAtom) ? store.get(selectedModelAtom) : null);

	useEffect(() => {
		if (!enabled || !config) return;
		const selected = store.get(selectedModelAtom);
		let recentModel = selected;
		try {
			recentModel = localStorage.getItem(SELECTED_MODEL_STORAGE_KEY) ?? recentModel;
		} catch {
			// The in-memory choice is still available when storage is blocked.
		}
		const { key, unavailable } = resolveNewChatModel(
			config,
			previousModel.current,
			recentModel,
			applied.current ? selected : null,
		);
		applied.current = true;
		if (key !== selected) store.set(selectedModelAtom, key);
		if (unavailable) {
			showToast({
				variant: "info",
				message: key
					? t("defaultModelSection.fallback", { unavailable, model: key })
					: t("defaultModelSection.noFallback", { unavailable }),
			});
		}
	}, [config, enabled, store, t]);
}
