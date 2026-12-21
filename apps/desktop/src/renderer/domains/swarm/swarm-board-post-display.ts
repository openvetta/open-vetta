/** The envelope the swarm kernel wraps each board post in before it reaches a worker's model. */
const BOARD_POST = /<board_post seq="(\d+)" from="([^"]*)" intent="([^"]*)">\n([\s\S]*?)\n<\/board_post>/g;

/**
 * A worker's input is board posts in the model's envelope. For people, each post becomes a header
 * line (author · intent · #seq) above its text; any other text is left as it is.
 */
export function displayBoardPosts(text: string, intentLabel: (intent: string) => string): string {
	if (!text.includes("<board_post")) return text;
	return text.replace(
		BOARD_POST,
		(_match, seq: string, from: string, intent: string, body: string) =>
			`${from} · ${intentLabel(intent)} · #${seq}\n${body}`,
	);
}
