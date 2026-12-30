import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { useStore } from "jotai";
import { useEffect } from "react";
import { setInputEditor } from "../inputEditorHandle";

/** 把编辑器实例登记到所在对话的 handle；共享编辑器负责同步只读态。 */
export function EditorHandlePlugin(): null {
	const [editor] = useLexicalComposerContext();
	const store = useStore();

	useEffect(() => {
		setInputEditor(editor, store);
		return () => setInputEditor(null, store);
	}, [editor, store]);
	return null;
}
