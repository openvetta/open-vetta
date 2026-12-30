import { recordInputFilesAdded } from "@shared/lib/app-monitor-events";
import { isImagePath } from "@shared/lib/input-tokens";
import { prepareLocalAttachments } from "@shared/lib/remote-attachments";
import { pathBasename } from "@shared/lib/utils";
import type { MentionedFile } from "@shared/store/atoms";
import { browserCapturesAtom, messageNotesAtom } from "@shared/store/atoms";
import type { FilePreviewContext, FilePreviewItem } from "@shared/store/file-preview-atoms";
import { useSetAtom, useStore } from "jotai";
import { useCallback } from "react";
import { focusInputEditor, insertFileToken, insertImageToken, removeImageToken } from "./editor/inputEditorHandle";
import { persistBase64Images } from "./editor/persistImages";

async function readFileSize(path: string): Promise<number | undefined> {
	const stat = await window.vetta.fs.stat(path).catch(() => null);
	return stat && stat.size > 0 ? stat.size : undefined;
}

export function useInputBarAttachmentModel({
	activeRuntimeId,
	effectiveCwd,
	hasSession,
	imageAttachments,
	setAppshotAttachment,
	setFilePreview,
	setInputValue,
	setMentionedFiles,
	setPendingMessageEdit,
	setPromptAttachment,
}: {
	activeRuntimeId?: string;
	effectiveCwd: string;
	hasSession: boolean;
	imageAttachments: ReadonlyArray<{ path: string; name: string; url: string }>;
	setAppshotAttachment: (value: null) => void;
	setFilePreview: (value: FilePreviewItem | FilePreviewContext | null) => void;
	setInputValue: (value: string) => void;
	setMentionedFiles: (value: MentionedFile[]) => void;
	setPendingMessageEdit: (value: null) => void;
	setPromptAttachment: (value: null) => void;
}) {
	const store = useStore();
	const setCaptures = useSetAtom(browserCapturesAtom);
	const setNotes = useSetAtom(messageNotesAtom);
	const handleSelectImages = useCallback(async () => {
		if (!hasSession) return;
		const selected = await window.vetta.dialog.selectImages();
		const paths = await persistBase64Images(selected, activeRuntimeId ?? null, "image-dialog");
		for (const path of paths) insertImageToken(path, undefined, store);
		focusInputEditor(store);
	}, [activeRuntimeId, hasSession, store]);

	const handleSelectFiles = useCallback(async () => {
		if (!hasSession) return;
		const selected = await window.vetta.dialog.selectFiles(effectiveCwd || undefined);
		const prepared = await prepareLocalAttachments(
			selected.map((path) => ({ path })),
			{ cwd: effectiveCwd, sessionId: activeRuntimeId },
		);
		const additions: Array<{ path: string; name: string; isDirectory: false; sizeBytes?: number }> = [];
		for (const { path } of prepared) {
			if (isImagePath(path)) insertImageToken(path, undefined, store);
			else insertFileToken(path, false, undefined, store);
			const sizeBytes = await readFileSize(path);
			additions.push({
				path,
				name: pathBasename(path),
				isDirectory: false,
				...(sizeBytes === undefined ? {} : { sizeBytes }),
			});
		}
		if (additions.length > 0) recordInputFilesAdded("file-dialog", additions);
		focusInputEditor(store);
	}, [activeRuntimeId, effectiveCwd, hasSession, store]);

	const openImagePreview = useCallback(
		(index: number) => setFilePreview({ items: [...imageAttachments], index }),
		[imageAttachments, setFilePreview],
	);
	const removeImage = useCallback(
		(path: string) => {
			removeImageToken(path, store);
			focusInputEditor(store);
		},
		[store],
	);
	const removePromptAttachment = useCallback(() => setPromptAttachment(null), [setPromptAttachment]);
	const removeAppshot = useCallback(() => setAppshotAttachment(null), [setAppshotAttachment]);
	const cancelPendingEdit = useCallback(() => {
		setCaptures([]);
		setNotes([]);
		setPendingMessageEdit(null);
		setInputValue("");
		setMentionedFiles([]);
		setAppshotAttachment(null);
	}, [setCaptures, setNotes, setAppshotAttachment, setInputValue, setMentionedFiles, setPendingMessageEdit]);

	return {
		cancelPendingEdit,
		handleSelectFiles,
		handleSelectImages,
		openImagePreview,
		removeAppshot,
		removeImage,
		removePromptAttachment,
	};
}
