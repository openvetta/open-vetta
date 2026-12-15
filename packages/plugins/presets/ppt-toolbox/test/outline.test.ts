import { describe, expect, it } from "vitest";
import { MAX_BULLETS, MAX_SLIDES, normalizeFileName, normalizeOutline, OutlineError } from "../src/pptx/outline";

const base = { fileName: "deck", title: "Title", slides: [{ title: "One" }] };

describe("normalizeFileName", () => {
	it("补 .pptx 且不重复", () => {
		expect(normalizeFileName("deck")).toBe("deck.pptx");
		expect(normalizeFileName("deck.pptx")).toBe("deck.pptx");
		expect(normalizeFileName("deck.PPTX")).toBe("deck.pptx");
	});

	it("丢弃路径部分，避免写穿工作目录", () => {
		expect(normalizeFileName("../../etc/deck")).toBe("deck.pptx");
		expect(normalizeFileName("C:\\work\\deck.pptx")).toBe("deck.pptx");
		expect(normalizeFileName("/tmp/deck.pptx")).toBe("deck.pptx");
	});

	it("去掉 Windows 非法字符与保留名", () => {
		expect(normalizeFileName('a<b>c:d"e|f?g*h')).toBe("abcdefgh.pptx");
		expect(normalizeFileName("con")).toBe("_con.pptx");
		expect(normalizeFileName("LPT1.pptx")).toBe("_LPT1.pptx");
	});

	it("空名字直接拒绝", () => {
		expect(() => normalizeFileName("   ")).toThrow(OutlineError);
		expect(() => normalizeFileName("/")).toThrow(OutlineError);
	});
});

describe("normalizeOutline", () => {
	it("补齐默认值", () => {
		const outline = normalizeOutline(base);
		expect(outline.fileName).toBe("deck.pptx");
		expect(outline.subtitle).toBe("");
		expect(outline.accentColor).toBe("#C43E1C");
		expect(outline.aspect).toBe("16:9");
		expect(outline.slides[0]).toEqual({ title: "One", bullets: [], notes: "" });
	});

	it("接受 4:3 与自定义主题色", () => {
		const outline = normalizeOutline({ ...base, aspect: "4:3", accentColor: "#0a84ff" });
		expect(outline.aspect).toBe("4:3");
		expect(outline.accentColor).toBe("#0a84ff");
	});

	it("拒绝非法主题色、比例与空大纲", () => {
		expect(() => normalizeOutline({ ...base, accentColor: "red" })).toThrow(/#RRGGBB/);
		expect(() => normalizeOutline({ ...base, aspect: "1:1" })).toThrow(/aspect/);
		expect(() => normalizeOutline({ ...base, slides: [] })).toThrow(/non-empty/);
		expect(() => normalizeOutline(null)).toThrow(/must be an object/);
	});

	it("页数、要点数与文本长度都有上限", () => {
		const tooManySlides = Array.from({ length: MAX_SLIDES + 1 }, (_, i) => ({ title: `S${i}` }));
		expect(() => normalizeOutline({ ...base, slides: tooManySlides })).toThrow(/exceeds/);

		const tooManyBullets = Array.from({ length: MAX_BULLETS + 1 }, (_, i) => `b${i}`);
		expect(() => normalizeOutline({ ...base, slides: [{ title: "One", bullets: tooManyBullets }] })).toThrow(/bullets exceeds/);

		expect(() => normalizeOutline({ ...base, slides: [{ title: "One", bullets: ["x".repeat(401)] }] })).toThrow(/400/);
		expect(() => normalizeOutline({ ...base, title: "" })).toThrow(/must not be empty/);
	});

	it("要点里的非字符串元素被拒绝而不是静默转成字符串", () => {
		expect(() => normalizeOutline({ ...base, slides: [{ title: "One", bullets: [42] }] })).toThrow(/must be a string/);
	});

	it("空副标题、空备注与空白要点不算错误", () => {
		const outline = normalizeOutline({
			...base,
			subtitle: "  ",
			slides: [{ title: "One", bullets: ["  ", "要点"], notes: "" }],
		});
		expect(outline.subtitle).toBe("");
		expect(outline.slides[0]).toEqual({ title: "One", bullets: ["要点"], notes: "" });
	});

	it("把 Windows 的 CRLF 统一成 LF", () => {
		const outline = normalizeOutline({ ...base, slides: [{ title: "One", bullets: ["第一行\r\n第二行"] }] });
		expect(outline.slides[0]?.bullets[0]).toBe("第一行\n第二行");
	});

	it("备注保留为讲者稿", () => {
		const outline = normalizeOutline({ ...base, slides: [{ title: "One", notes: "讲 3 分钟" }] });
		expect(outline.slides[0]?.notes).toBe("讲 3 分钟");
	});
});
