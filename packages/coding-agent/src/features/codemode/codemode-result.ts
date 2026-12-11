import type { CodemodeResult } from "@earendil-works/pi-codemode";
import type { ImageContent, TextContent } from "@vetta/ai";

/** Model-facing text beyond this is cut; the script is told to filter inside instead. */
export const CODEMODE_MAX_RESULT_CHARS = 100_000;

const EMPTY_RESULT_TEXT = "Script finished without output. Use text(), console.log() or return to send something back.";

export interface RenderedCodemodeResult {
	readonly content: (TextContent | ImageContent)[];
	readonly isError: boolean;
}

/** Only what the script chose to emit reaches the model: text, console lines, the return value, images. */
export function renderCodemodeResult(result: CodemodeResult): RenderedCodemodeResult {
	const lines: string[] = [];
	const consoleLines: string[] = [];
	const images: ImageContent[] = [];
	for (const item of result.output) {
		if (item.type === "image") images.push({ type: "image", data: item.data, mimeType: item.mimeType });
		else if (item.console) consoleLines.push(item.text);
		else lines.push(item.text);
	}
	if (consoleLines.length > 0) lines.push(`<console_output>\n${consoleLines.join("\n")}\n</console_output>`);
	if (result.ok) {
		const value = renderReturnValue(result.value);
		if (value !== undefined) lines.push(value);
	} else {
		lines.push(`Script error: ${result.error.stack ?? result.error.message}`);
	}
	if (lines.length === 0 && images.length === 0) lines.push(EMPTY_RESULT_TEXT);
	const content: (TextContent | ImageContent)[] = [];
	if (lines.length > 0) content.push({ type: "text", text: truncate(lines.join("\n")) });
	content.push(...images);
	return { content, isError: !result.ok };
}

function renderReturnValue(value: unknown): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value === "string") return value;
	return JSON.stringify(value, null, 2);
}

function truncate(text: string): string {
	if (text.length <= CODEMODE_MAX_RESULT_CHARS) return text;
	const omitted = text.length - CODEMODE_MAX_RESULT_CHARS;
	return `${text.slice(0, CODEMODE_MAX_RESULT_CHARS)}\n[output truncated, ${omitted} more characters. Filter or summarize inside the script.]`;
}
