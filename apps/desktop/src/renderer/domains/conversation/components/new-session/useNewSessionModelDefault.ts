import { activeSessionAtom, selectedModelAtom } from "@shared/store/atoms";
import { localModelsConfigAtom } from "@shared/store/model-catalog-atoms";
import { readRecentChatModel, resolveNewChatModel } from "@shared/store/new-chat-model";
import { showToast } from "@shared/store/toast-atoms";
import { useAtomValue, useStore } from "jotai";
import { useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

/** Resolve the initial selection once, leaving any later choice in the composer to the user. */
export function useNewSessionModelDefault(): void {
	const config = useAtomValue(localModelsConfigAtom);
	const store = useStore();
	const { t } = useTranslation("settings");
	const applied = useRef(false);
	const previousModel = useRef(store.get(activeSessionAtom) ? store.get(selectedModelAtom) : null);
	const notice = useRef<string | null>(null);

	useLayoutEffect(() => {
		if (!config) return;
		const selected = store.get(selectedModelAtom);
		const { key, unavailable } = resolveNewChatModel(
			config,
			previousModel.current,
			readRecentChatModel(selected),
			applied.current ? selected : null,
		);
		applied.current = true;
		if (key !== selected) store.set(selectedModelAtom, key);
		if (unavailable) {
			const signature = `${unavailable}\u0000${key ?? ""}`;
			if (notice.current !== signature) {
				notice.current = signature;
				showToast({
					variant: "info",
					message: key
						? t("defaultModelSection.fallback", { unavailable, model: key })
						: t("defaultModelSection.noFallback", { unavailable }),
				});
			}
		} else {
			notice.current = null;
		}
	}, [config, store, t]);
}
