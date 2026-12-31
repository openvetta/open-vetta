import { resolveLocalFilePath } from "@shared/lib/resolve-local-file-path";
import { pathBasename, pathDirname } from "@shared/lib/utils";
import { filePreviewAtom, openInlineFilePreviewAtom, resolvedThemeAtom } from "@shared/store/atoms";
import { useAtomValue, useStore } from "jotai";
import { useCallback } from "react";

export interface MarkdownPreviewModel {
	theme: "light" | "dark";
	onOpenExternal: (href: string) => void;
	/** Opens a file linked from the document, in the surface the document itself is shown in. */
	onOpenFile: (path: string) => void;
}

export function useMarkdownPreviewModel(sourcePath?: string): MarkdownPreviewModel {
	const theme = useAtomValue(resolvedThemeAtom);
	const store = useStore();

	const onOpenExternal = useCallback((href: string) => {
		void window.vetta.shell.openExternal(href);
	}, []);

	const onOpenFile = useCallback(
		(path: string) => {
			if (!sourcePath) return;
			const resolved = resolveLocalFilePath(path, pathDirname(sourcePath));
			const item = { name: pathBasename(resolved), path: resolved };
			// The full-screen preview covers the panel, so a click can only come from it while open.
			if (store.get(filePreviewAtom)) store.set(filePreviewAtom, item);
			else store.set(openInlineFilePreviewAtom, item);
		},
		[sourcePath, store],
	);

	return {
		theme,
		onOpenExternal,
		onOpenFile,
	};
}
