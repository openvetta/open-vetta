import PptxGenJS from "pptxgenjs";
import { describe, expect, it } from "vitest";
import { bodyFontSize, buildPptx, presentationLayout, renderOutline, stripControlChars, toBase64 } from "../src/pptx/build";
import { normalizeOutline } from "../src/pptx/outline";
import { decodeBase64, decodeXmlEntities, extractSlideText, paragraphText, readPptx } from "../src/pptx/read";

const outline = normalizeOutline({
	fileName: "季度复盘",
	title: "Q4 复盘",
	subtitle: "团队 & 产品",
	accentColor: "#0A84FF",
	slides: [
		{ title: "亮点", bullets: ["营收 <增长> 20%", "留存 \"92%\""], notes: "讲 3 分钟" },
		{ title: "风险", bullets: [] },
	],
});

describe("版式计算", () => {
	it("16:9 与 4:3 的页面尺寸", () => {
		expect(presentationLayout(outline)).toEqual({ width: 13.333, height: 7.5 });
		expect(presentationLayout({ ...outline, aspect: "4:3" })).toEqual({ width: 10, height: 7.5 });
	});

	it("要点越多字号越小，且不小于 12", () => {
		expect(bodyFontSize(1)).toBe(24);
		expect(bodyFontSize(4)).toBe(20);
		expect(bodyFontSize(6)).toBe(16);
		expect(bodyFontSize(12)).toBe(12);
		expect(bodyFontSize(99)).toBe(12);
	});
});

describe("文本净化", () => {
	it("剥掉 XML 1.0 非法控制字符，保留换行与制表", () => {
		expect(stripControlChars("a\u0000b\u0008c\u000bd\te\nf")).toBe("abcd\te\nf");
	});

	it("base64 编解码往返字节一致", () => {
		const bytes = new Uint8Array([0, 1, 2, 250, 255, 66]);
		expect(Array.from(decodeBase64(toBase64(bytes)))).toEqual([0, 1, 2, 250, 255, 66]);
	});

	it("还原 XML 实体（含数字实体）", () => {
		expect(decodeXmlEntities("&lt;a&gt; &amp; &quot;b&quot; &#65; &#x42;")).toBe('<a> & "b" A B');
	});

	it("同一段落里的多个文本片段拼回一行", () => {
		expect(paragraphText("<a:p><a:r><a:t>营收 </a:t></a:r><a:r><a:t>↑20%</a:t></a:r></a:p>")).toBe("营收 ↑20%");
		expect(extractSlideText("<a:p><a:t>标题</a:t></a:p><a:p/>")).toEqual(["标题"]);
	});
});

describe("生成与回读", () => {
	it("封面 + 正文页 + 备注都能原样读回", async () => {
		const base64 = await renderOutline(outline);
		expect(base64.length).toBeGreaterThan(1000);

		const presentation = await readPptx(decodeBase64(base64));
		expect(presentation.slideCount).toBe(3);
		expect(presentation.slides[0]).toMatchObject({ title: "Q4 复盘", bullets: ["团队 & 产品"] });
		expect(presentation.slides[1]).toMatchObject({
			title: "亮点",
			bullets: ["营收 <增长> 20%", "留存 \"92%\""],
			notes: "讲 3 分钟",
		});
		expect(presentation.slides[2]).toMatchObject({ title: "风险", bullets: [] });
	});

	it("没有要点的正文页也能生成，不会因为空数组失败", async () => {
		const onlyTitles = normalizeOutline({
			fileName: "outline",
			title: "Only titles",
			slides: Array.from({ length: 5 }, (_, i) => ({ title: `Section ${i + 1}` })),
		});
		const presentation = await readPptx(decodeBase64(await renderOutline(onlyTitles)));
		expect(presentation.slides.map((slide) => slide.title)).toEqual([
			"Only titles",
			"Section 1",
			"Section 2",
			"Section 3",
			"Section 4",
			"Section 5",
		]);
	});

	it("buildPptx 可以被独立调用（不经过 base64 编码）", async () => {
		const deck = buildPptx(outline, new PptxGenJS());
		const output = await deck.write({ outputType: "uint8array", compression: true });
		expect(output).toBeInstanceOf(Uint8Array);
	});

	it("非 pptx 字节给出可读错误", async () => {
		await expect(readPptx(new TextEncoder().encode("not a zip"))).rejects.toThrow(/Not a valid pptx archive/);
	});
});
