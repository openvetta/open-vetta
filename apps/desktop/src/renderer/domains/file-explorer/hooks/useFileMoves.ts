import { pathBasename, pathDirname, pathJoin } from "@shared/lib/utils";
import { showToast } from "@shared/store/toast-atoms";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { FILE_EXPLORER_ENTRY_EXISTS_ERROR } from "@/preload/file-explorer-entry-name";
import { selectMovablePaths } from "../services/file-drop";

/** 误拖往往过一会儿才发现，比普通提示多留几秒。 */
const UNDO_TOAST_MS = 8000;

export function moveErrorKey(error: unknown) {
	return String(error).includes(FILE_EXPLORER_ENTRY_EXISTS_ERROR)
		? "fileExplorer.moveAlreadyExists"
		: "fileExplorer.moveFailed";
}

interface UseFileMovesInput {
	moveEntry: (srcPath: string, destDir: string) => Promise<void>;
	onError: (message: string) => void;
}

/** 拖放移动文件：移动后给一条可撤销的提示，撤销把这一批都放回原来的文件夹。 */
export function useFileMoves({
	moveEntry,
	onError,
}: UseFileMovesInput): (srcPaths: readonly string[], destDir: string) => Promise<void> {
	const { t } = useTranslation("chat");

	return useCallback(
		async (srcPaths, destDir) => {
			const moved: string[] = [];
			for (const srcPath of selectMovablePaths(srcPaths, destDir)) {
				try {
					await moveEntry(srcPath, destDir);
					moved.push(srcPath);
				} catch (error: unknown) {
					onError(t(moveErrorKey(error)));
					break;
				}
			}
			const first = moved[0];
			if (first === undefined) return;

			const undo = async (): Promise<void> => {
				for (const srcPath of moved) {
					try {
						await moveEntry(pathJoin(destDir, pathBasename(srcPath)), pathDirname(srcPath));
					} catch (error: unknown) {
						console.warn("[file-explorer] undo move failed", error);
						showToast({
							variant: "error",
							message: t("fileExplorer.moveUndoFailed", { name: pathBasename(srcPath) }),
						});
					}
				}
			};
			const folder = pathBasename(destDir);
			showToast({
				key: "file-explorer-move",
				variant: "success",
				message:
					moved.length === 1
						? t("fileExplorer.moved", { name: pathBasename(first), folder })
						: t("fileExplorer.movedMany", { total: moved.length, folder }),
				durationMs: UNDO_TOAST_MS,
				action: { label: t("fileExplorer.moveUndo"), onClick: () => void undo() },
			});
		},
		[moveEntry, onError, t],
	);
}
