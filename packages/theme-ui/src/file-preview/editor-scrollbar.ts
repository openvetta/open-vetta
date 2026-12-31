import { ViewPlugin } from "@codemirror/view";
import { attachScrollbarPresence } from "../shared/scrollbar-presence";
import "../shared/presence-scrollbar.css";

/** 滚动容器由 CodeMirror 创建，不能直接用 `ScrollArea`，这里给它挂上同一套滚动条。 */
export const editorScrollbar = ViewPlugin.define((view) => {
	view.scrollDOM.classList.add("presence-scrollbar");
	return { destroy: attachScrollbarPresence(view.scrollDOM) };
});
