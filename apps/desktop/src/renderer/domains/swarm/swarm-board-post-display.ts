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
