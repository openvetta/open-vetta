import {
	activeSessionAtom,
	isConversationBusyAtom,
	promptSuggestionDismissedAtom,
	promptSuggestionsAtom,
} from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

export interface SuggestionBubblesModel {
	suggestions: readonly string[];
	/** 第一条还能用 Tab 填入（没被打字、Esc 或 Tab 用掉）。 */
	tabHintVisible: boolean;
	sendTooltip: string;
}

const NO_SUGGESTIONS: readonly string[] = [];

export function useSuggestionBubblesModel(): SuggestionBubblesModel {
	const { t } = useTranslation("chat");
	const runtimeId = useAtomValue(activeSessionAtom)?.runtimeId;
	const suggestionsMap = useAtomValue(promptSuggestionsAtom);
	const dismissed = useAtomValue(promptSuggestionDismissedAtom);
	const busy = useAtomValue(isConversationBusyAtom);
	const list = runtimeId ? suggestionsMap[runtimeId] : undefined;

	return {
		suggestions: list ?? NO_SUGGESTIONS,
		tabHintVisible: Boolean(runtimeId && list && dismissed[runtimeId] !== list && !busy),
		sendTooltip: t("suggestionBubbles.sendTooltip"),
	};
}
