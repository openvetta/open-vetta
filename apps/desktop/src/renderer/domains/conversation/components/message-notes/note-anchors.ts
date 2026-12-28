import { expandRangeToFormulas, rangeToText } from "@shared/lib/formula-selection";
import { MAX_NOTE_QUOTE_LENGTH, type MessageNote } from "../../../../../shared/message-notes";

/** 消息行里放正文的元素；批注的位置都相对它计算，编号圆标不在其中。 */
export const NOTE_CONTENT_ATTRIBUTE = "data-note-content";

function contentAround(node: Node): HTMLElement | null {
	const element = node instanceof Element ? node : node.parentElement;
	return element?.closest<HTMLElement>(`[${NOTE_CONTENT_ATTRIBUTE}]`) ?? null;
}

/**
 * 选区落在哪条消息里。连点三下选中末段时，浏览器会把终点放到下一条消息的开头：
 * 多出来的部分没有文字，就收回到本条消息末尾；真的跨了两条消息则不支持。
 */
export function rangeInMessage(range: Range): { content: HTMLElement; range: Range } | null {
	const content = contentAround(range.startContainer);
	if (!content) return null;
	if (content.contains(range.endContainer)) return { content, range };
	const overflow = range.cloneRange();
	overflow.setStart(content, content.childNodes.length);
	if (overflow.toString().trim() !== "") return null;
	const clamped = range.cloneRange();
	clamped.setEnd(content, content.childNodes.length);
	return { content, range: clamped };
}

/** 由选区建一条还没写评论的批注，连同它在页面上的范围。只在用户点「添加批注」时算一次。 */
export function createMessageNote(selected: Range): { note: MessageNote; range: Range } | null {
	const target = rangeInMessage(selected);
	const entryId = target?.content.getAttribute(NOTE_CONTENT_ATTRIBUTE);
	if (!target || !entryId) return null;
	const range = expandRangeToFormulas(target.range);
	const quote = rangeToText(range).slice(0, MAX_NOTE_QUOTE_LENGTH).trim();
	if (!quote) return null;
	const before = document.createRange();
	before.setStart(target.content, 0);
	before.setEnd(range.startContainer, range.startOffset);
	return {
		note: {
			id: crypto.randomUUID(),
			entryId,
			quote,
			comment: "",
			anchor: { start: before.toString().length, text: range.toString().slice(0, MAX_NOTE_QUOTE_LENGTH) },
		},
		range,
	};
}

/** text 在 source 里离 start 最近的一处；找不到返回 -1。 */
function nearestIndexOf(source: string, text: string, start: number): number {
	if (source.startsWith(text, start)) return start;
	const after = source.indexOf(text, start);
	const before = start > 0 ? source.lastIndexOf(text, start) : -1;
	if (before < 0) return after;
	if (after < 0) return before;
	return start - before <= after - start ? before : after;
}

/**
 * 在重新挂载或内容变化后的消息里找回批注的范围。
 * 原文暂时不在页面上（被折叠、公式还没渲染）时返回 null，内容再变时重试。
 */
export function locateNote(content: HTMLElement, anchor: MessageNote["anchor"]): Range | null {
	if (!anchor.text) return null;
	const start = nearestIndexOf(content.textContent ?? "", anchor.text, anchor.start);
	if (start < 0) return null;
	const end = start + anchor.text.length;
	const range = document.createRange();
	const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
	let offset = 0;
	let started = false;
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const length = node.nodeValue?.length ?? 0;
		if (!started && start < offset + length) {
			range.setStart(node, start - offset);
			started = true;
		}
		if (started && end <= offset + length) {
			range.setEnd(node, end - offset);
			return range;
		}
		offset += length;
	}
	return null;
}

/** 之前找到的范围是否仍然有效。Range 会跟着 DOM 变化，流式追加内容时不必重新查找。 */
export function isNoteRangeCurrent(range: Range, content: HTMLElement, anchor: MessageNote["anchor"]): boolean {
	return content.contains(range.startContainer) && range.toString() === anchor.text;
}
