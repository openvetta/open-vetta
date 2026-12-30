import type { AtPanelItem } from "@domains/conversation/components/AtPanel";
import {
	focusInputEditor,
	insertMemberToken,
	replaceInputSegments,
} from "@domains/conversation/components/input-bar/editor/inputEditorHandle";
import { inputSegmentsAtom } from "@shared/store/chat-atoms";
import { useSwarmView } from "@shared/store/swarm-atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useStore } from "jotai";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useSwarmActions } from "./swarm-actions";
import { readSwarmDirective, SWARM_MENTION_KIND, swarmMentionItems } from "./swarm-mentions";

export interface SwarmComposer {
	/** Live workers for the top of the @ panel; empty without a running swarm. */
	readonly atItems: readonly AtPanelItem[];
	/** Puts a worker token in the draft; returns false for items that are not workers. */
	readonly selectAtItem: (item: AtPanelItem) => boolean;
	/**
	 * Sends a draft that names a worker to that worker. Returns false when the draft names none and
	 * should go to the coordinator as usual; a refused message stays in the draft.
	 */
	readonly sendDirective: () => Promise<boolean>;
}

/** The coordinator session's composer, while a swarm runs: @ a worker to message it directly. */
export function useSwarmComposer(sessionId: string | null | undefined): SwarmComposer {
	const { t } = useTranslation("swarm");
	const store = useStore();
	const view = useSwarmView(sessionId);
	const actions = useSwarmActions(sessionId ?? null);
	const atItems = useMemo(() => swarmMentionItems(view), [view]);

	const selectAtItem = useCallback(
		(item: AtPanelItem) => {
			if (item.kind !== SWARM_MENTION_KIND) return false;
			const name = item.name.replace(/^@+/, "");
			insertMemberToken(item.id, name, name, item.avatar, item.meta, { replaceTrigger: true }, store);
			return true;
		},
		[store],
	);

	const { directMessage } = actions;
	const sendDirective = useCallback(async () => {
		const directive = readSwarmDirective(store.get(inputSegmentsAtom));
		if (!directive) return false;
		if (!directive.text) {
			showToast({
				variant: "info",
				title: t("direct.emptyTitle"),
				message: t("direct.empty", { worker: directive.worker }),
			});
			focusInputEditor(store);
			return true;
		}
		if (await directMessage(directive.worker, directive.text)) replaceInputSegments([], store);
		focusInputEditor(store);
		return true;
	}, [directMessage, store, t]);

	return { atItems, selectAtItem, sendDirective };
}
