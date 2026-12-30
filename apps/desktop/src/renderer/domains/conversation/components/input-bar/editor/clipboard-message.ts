import type { useStore } from "jotai";
import { createClipboardInsertionParts } from "./clipboard-message-parts";
import { insertInputParts } from "./inputEditorHandle";

export function insertClipboardMessage(
	clipboardText: string,
	imagePaths: readonly string[],
	store?: ReturnType<typeof useStore>,
): void {
	insertInputParts(createClipboardInsertionParts(clipboardText, imagePaths), store);
}
