/**
 * 批注原文的高亮。用 CSS Custom Highlight 画，不往消息里插元素：Markdown 不重渲染，
 * 消息高度不变，滚动时没有额外计算。样式见 styles.css 的 ::highlight(vetta-message-note)。
 */
const HIGHLIGHT_NAME = "vetta-message-note";
const ranges = new Map<string, Range>();
let highlight: Highlight | null = null;

function registered(): Highlight | null {
	if (highlight) return highlight;
	if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return null;
	highlight = new Highlight();
	CSS.highlights.set(HIGHLIGHT_NAME, highlight);
	return highlight;
}

export function setNoteHighlight(id: string, range: Range | null): void {
	const previous = ranges.get(id);
	if (previous === range || (!previous && !range)) return;
	if (previous) highlight?.delete(previous);
	if (range) {
		ranges.set(id, range);
		registered()?.add(range);
	} else {
		ranges.delete(id);
	}
}

/** 批注原文当前在页面上的范围；所在消息被虚拟列表卸载时没有。 */
export function getNoteRange(id: string): Range | null {
	const range = ranges.get(id);
	return range?.startContainer.isConnected ? range : null;
}
