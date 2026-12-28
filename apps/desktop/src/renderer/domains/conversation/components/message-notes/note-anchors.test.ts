// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { clampToViewport, placeBeside } from "./floating-placement";
import { createMessageNote, locateNote, NOTE_CONTENT_ATTRIBUTE, rangeInMessage } from "./note-anchors";

afterEach(() => document.body.replaceChildren());

function messages(...bodies: string[]): HTMLElement[] {
	document.body.innerHTML = bodies
		.map((body, index) => `<div ${NOTE_CONTENT_ATTRIBUTE}="m${index}">${body}</div>`)
		.join("");
	return [...document.body.children] as HTMLElement[];
}

function range(start: Node, startOffset: number, end: Node, endOffset: number): Range {
	const created = document.createRange();
	created.setStart(start, startOffset);
	created.setEnd(end, endOffset);
	return created;
}

it("原文出现多次时，重新挂载后仍定位到当初选的那一处", () => {
	const [content] = messages("<p>重复 A 重复 B 重复</p>");
	const text = content.querySelector("p")?.firstChild as Text;
	const created = createMessageNote(range(text, 5, text, 7));
	expect(created?.note).toMatchObject({ entryId: "m0", quote: "重复", anchor: { start: 5, text: "重复" } });
	// 代码高亮、流式收尾都会把文字拆到别的节点里。
	content.innerHTML = "<p>重复 A <b>重</b>复 B 重复</p>";
	const located = locateNote(content, created?.note.anchor ?? { start: 0, text: "" });
	expect(located?.toString()).toBe("重复");
	expect(located?.startContainer.parentElement?.tagName).toBe("B");
});

it("原文不在页面上时不乱标", () => {
	const [content] = messages("<p>别的内容</p>");
	expect(locateNote(content, { start: 0, text: "折叠掉的一段" })).toBeNull();
});

it("终点落在下一条消息开头时收回到本条；真的跨两条消息则不支持", () => {
	const [first, second] = messages("<p>第一条</p>", "<p>第二条</p>");
	const start = first.querySelector("p")?.firstChild as Text;
	const next = second.querySelector("p") as HTMLElement;
	expect(rangeInMessage(range(start, 0, next, 0))?.range.toString()).toBe("第一条");
	expect(rangeInMessage(range(start, 0, next.firstChild as Text, 2))).toBeNull();
});

it("小窗优先放在选区下方，放不下放上方，选区占满屏时也留在屏幕内", () => {
	const size = { width: 320, height: 200 };
	const viewport = { width: 1000, height: 800 };
	expect(placeBeside({ left: 100, right: 300, top: 100, bottom: 120 }, size, viewport)).toEqual({ x: 100, y: 130 });
	expect(placeBeside({ left: 100, right: 300, top: 700, bottom: 720 }, size, viewport)).toEqual({ x: 100, y: 490 });
	expect(placeBeside({ left: 100, right: 300, top: -50, bottom: 900 }, size, viewport)).toEqual({ x: 310, y: 592 });
	expect(clampToViewport({ x: -40, y: 2000 }, size, viewport)).toEqual({ x: 8, y: 592 });
});
