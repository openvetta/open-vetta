import type { ChatConversationItem } from "@shared/store/atoms";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

/** The envelope the swarm kernel wraps each board post in before it reaches a worker's model. */
const BOARD_POST = /<board_post seq="(\d+)" from="([^"]*)" intent="([^"]*)">\n([\s\S]*?)\n<\/board_post>/g;

/** How the envelope's author and intent read to people. */
export interface BoardPostLabels {
	/** The queen's name; the envelope calls it `@coordinator`. */
	readonly queen: string;
	readonly intent: (intent: string) => string;
}

/**
 * A worker's input is board posts in the model's envelope. For people, each post becomes a header
 * line (author · intent · #seq) above its text; any other text is left as it is.
 */
export function displayBoardPosts(text: string, labels: BoardPostLabels): string {
	if (!text.includes("<board_post")) return text;
	return text.replace(
		BOARD_POST,
		(_match, seq: string, from: string, intent: string, body: string) =>
			`${from === "@coordinator" ? labels.queen : from} · ${labels.intent(intent)} · #${seq}\n${body}`,
	);
}

/** A child session's messages, with the board posts among a worker's input made readable. */
export function useReadableBoardPosts(messages: readonly ChatConversationItem[]): ChatConversationItem[] {
	const { t } = useTranslation("swarm");
	return useMemo(
		() =>
			messages.map((item) =>
				item.kind === "user" && item.text.includes("<board_post")
					? {
							...item,
							text: displayBoardPosts(item.text, {
								queen: t("coordinator.name"),
								intent: (intent) => t(`intent.${intent}`, { defaultValue: intent }),
							}),
						}
					: item,
			),
		[messages, t],
	);
}
