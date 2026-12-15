import type PptxGenJS from "pptxgenjs";
import type { Outline } from "./outline";

/**
 * 大纲 → .pptx 字节。版式刻意保守：只放标题、要点、备注和一条主题色带，
 * 不猜字体、不嵌入图片——字体由打开端按本机替换，这样文件在任何 PowerPoint /
 * Keynote / WPS 里都不会因为缺字体而错版。
 */

const INK = "1F2328";
const MUTED = "59636E";
const FONT = "Calibri";
/** 正文区左右留白（英寸）与起点。 */
const BODY_X = 0.6;
const BODY_Y = 1.55;
const BODY_W = 88;

export function presentationLayout(outline: Outline): { width: number; height: number } {
	return outline.aspect === "4:3" ? { width: 10, height: 7.5 } : { width: 13.333, height: 7.5 };
}

/** 要点越多字号越小；上限 24pt 对应 3 条以内，下限 12pt 对应 12 条。 */
export function bodyFontSize(bulletCount: number): number {
	if (bulletCount <= 3) return 24;
	if (bulletCount <= 5) return 20;
	if (bulletCount <= 8) return 16;
	return 12;
}

/** XML 1.0 不允许的控制字符会让整份文件在 Office 里报「需要修复」，这里提前剥掉。 */
export function stripControlChars(text: string): string {
	return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

export function buildPptx(outline: Outline, pptx: PptxGenJS): PptxGenJS {
	const { width, height } = presentationLayout(outline);
	pptx.layout = outline.aspect === "4:3" ? "LAYOUT_4x3" : "LAYOUT_WIDE";
	pptx.author = "Vetta";
	pptx.title = outline.title;
	if (outline.subtitle) pptx.subject = outline.subtitle;
	const accent = outline.accentColor.slice(1);

	// 封面：顶部色带 + 标题 + 副标题
	const cover = pptx.addSlide();
	cover.background = { color: "FFFFFF" };
	cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: width, h: height * 0.06, fill: { color: accent }, line: { color: accent } });
	cover.addText(stripControlChars(outline.title), {
		x: 0.8,
		y: 2.2,
		w: width - 1.6,
		h: 1.6,
		fontFace: FONT,
		fontSize: 40,
		bold: true,
		color: INK,
		valign: "bottom",
		fit: "shrink",
	});
	if (outline.subtitle) {
		cover.addText(stripControlChars(outline.subtitle), {
			x: 0.8,
			y: 3.9,
			w: width - 1.6,
			h: 1,
			fontFace: FONT,
			fontSize: 20,
			color: MUTED,
			valign: "top",
			fit: "shrink",
		});
	}

	// 正文页
	for (const slide of outline.slides) {
		const page = pptx.addSlide();
		page.background = { color: "FFFFFF" };
		page.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: width, h: 0.08, fill: { color: accent }, line: { color: accent } });
		page.addText(stripControlChars(slide.title), {
			x: BODY_X,
			y: 0.5,
			w: width - BODY_X * 2,
			h: 0.9,
			fontFace: FONT,
			fontSize: 28,
			bold: true,
			color: INK,
			valign: "middle",
			fit: "shrink",
		});
		if (slide.bullets.length > 0) {
			const fontSize = bodyFontSize(slide.bullets.length);
			const lines = slide.bullets.map((bullet) => ({
				text: stripControlChars(bullet),
				options: {
					// 字面量收窄：pptxgenjs 的 bullet.type 是联合类型，不写 as const 会被推成 string。
					bullet: { type: "bullet" as const },
					breakLine: true,
					paraSpaceAfter: Math.max(4, Math.round(fontSize * 0.4)),
				},
			}));
			page.addText(lines, {
				x: BODY_X,
				y: BODY_Y,
				w: `${BODY_W}%`,
				h: height - BODY_Y - 0.5,
				fontFace: FONT,
				fontSize,
				color: INK,
				valign: "top",
				fit: "shrink",
				autoFit: true,
				margin: 0,
			});
		}
		if (slide.notes) page.addNotes(stripControlChars(slide.notes));
	}
	return pptx;
}

export function toBase64(bytes: Uint8Array): string {
	let binary = "";
	const chunk = 0x8000;
	for (let i = 0; i < bytes.length; i += chunk) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
	}
	// btoa 在浏览器与 Node（≥16）都有；不引入 Buffer 以保持两端同构。
	return btoa(binary);
}

/**
 * 从大纲生成 .pptx 的 base64 字符串（供 ctx.fs.writeFile(path, content, "base64")）。
 *
 * pptxgenjs 按需加载：面板打开时不需要它，只有真正调用工具时才拉这份 ~300 kB 的生成器，
 * 插件入口因此保持轻量。
 */
export async function renderOutline(outline: Outline): Promise<string> {
	const { default: PptxGenJS } = await import("pptxgenjs");
	const pptx = buildPptx(outline, new PptxGenJS());
	const output = await pptx.write({ outputType: "uint8array", compression: true });
	if (!(output instanceof Uint8Array)) throw new Error("pptxgenjs did not return a Uint8Array");
	return toBase64(output);
}
