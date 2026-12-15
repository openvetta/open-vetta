/**
 * 演示文稿大纲：agent 提交的输入模型与校验/归一化。
 *
 * 纯逻辑、不依赖 DOM，便于在 Node 与浏览器测试中同样运行。
 */

export interface OutlineSlideInput {
	title: string;
	bullets?: string[];
	notes?: string;
}

export interface OutlineInput {
	/** 输出文件名；不含路径，扩展名可省略。 */
	fileName: string;
	title: string;
	/** 副标题，落在封面页。 */
	subtitle?: string;
	slides: OutlineSlideInput[];
	/** 主题色，#RRGGBB；缺省用 Office 橙。 */
	accentColor?: string;
	/** 页面比例：16:9 宽屏或 4:3。 */
	aspect?: "16:9" | "4:3";
}

export interface OutlineSlide {
	title: string;
	bullets: string[];
	notes: string;
}

export interface Outline {
	fileName: string;
	title: string;
	subtitle: string;
	slides: OutlineSlide[];
	accentColor: string;
	aspect: "16:9" | "4:3";
}

/** 封面 + 正文页的上限；超过这个数多半是 agent 把整篇文章拆成了页。 */
export const MAX_SLIDES = 60;
export const MAX_BULLETS = 12;
export const MAX_TEXT_LENGTH = 400;
const MAX_TITLE_LENGTH = 120;
const MAX_SLIDES_TOTAL_CHARS = 60_000;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const DEFAULT_ACCENT = "#C43E1C";
/** 文件名里的非法字符（覆盖 Windows 保留字符与控制字符）。 */
const FILENAME_FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export class OutlineError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "OutlineError";
	}
}

function clip(value: string, max: number, label: string): string {
	// 统一换行：Windows 粘贴进来的 CRLF 不能原样进 XML，否则同一段文字在两种平台上行数不同。
	const text = value.replace(/\r\n?/g, "\n").trim();
	if (!text) throw new OutlineError(`${label} must not be empty`);
	if (text.length > max) throw new OutlineError(`${label} exceeds ${max} characters (${text.length})`);
	return text;
}

/** 把 agent 给的文件名收成安全的 `<name>.pptx`：去路径、去非法字符、补扩展名。 */
export function normalizeFileName(raw: string): string {
	const base = raw.split(/[\\/]/).pop() ?? "";
	let name = base.replace(FILENAME_FORBIDDEN, "").trim();
	name = name.replace(/\.pptx$/i, "").trim();
	if (!name) throw new OutlineError("fileName must contain a non-empty name");
	if (WINDOWS_RESERVED.test(name)) name = `_${name}`;
	return `${name}.pptx`;
}

/**
 * 校验并归一化 agent 输入。所有长度上限都在这里一次性收口：
 * 工具 schema 只能约束结构，约束不了模型塞进来的文本量。
 */
export function normalizeOutline(input: unknown): Outline {
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		throw new OutlineError("outline must be an object");
	}
	const raw = input as Record<string, unknown>;
	const fileNameRaw = typeof raw.fileName === "string" ? raw.fileName : "";
	const fileName = normalizeFileName(fileNameRaw);
	const title = clip(String(raw.title ?? ""), MAX_TITLE_LENGTH, "title");
	// 空串等同于「没有副标题」：模型经常把不用到的字段写成 ""，不该因此整份大纲被拒。
	const subtitleRaw = typeof raw.subtitle === "string" ? raw.subtitle.trim() : "";
	const subtitle = subtitleRaw ? clip(subtitleRaw, MAX_TITLE_LENGTH, "subtitle") : "";
	if (!Array.isArray(raw.slides) || raw.slides.length === 0) {
		throw new OutlineError("slides must be a non-empty array");
	}
	if (raw.slides.length > MAX_SLIDES) {
		throw new OutlineError(`slides exceeds ${MAX_SLIDES} (${raw.slides.length}); split into multiple decks`);
	}
	const accentColor = typeof raw.accentColor === "string" ? raw.accentColor : DEFAULT_ACCENT;
	if (!COLOR_PATTERN.test(accentColor)) throw new OutlineError("accentColor must be #RRGGBB");
	const aspect = raw.aspect === "4:3" ? "4:3" : "16:9";
	if (raw.aspect !== undefined && raw.aspect !== "16:9" && raw.aspect !== "4:3") {
		throw new OutlineError('aspect must be "16:9" or "4:3"');
	}

	let total = title.length + subtitle.length;
	const slides: OutlineSlide[] = raw.slides.map((item, index) => {
		if (typeof item !== "object" || item === null || Array.isArray(item)) {
			throw new OutlineError(`slides[${index}] must be an object`);
		}
		const slide = item as Record<string, unknown>;
		const slideTitle = clip(String(slide.title ?? ""), MAX_TITLE_LENGTH, `slides[${index}].title`);
		const bullets = Array.isArray(slide.bullets) ? slide.bullets : [];
		if (bullets.length > MAX_BULLETS) {
			throw new OutlineError(`slides[${index}].bullets exceeds ${MAX_BULLETS} (${bullets.length})`);
		}
		const normalizedBullets = bullets
			.map((bullet, bulletIndex) => {
				if (typeof bullet !== "string") throw new OutlineError(`slides[${index}].bullets[${bulletIndex}] must be a string`);
				return bullet.trim();
			})
			// 空白要点直接丢弃：一个多余的空串不该让整份稿子失败。
			.filter((bullet) => bullet.length > 0)
			.map((bullet, bulletIndex) => clip(bullet, MAX_TEXT_LENGTH, `slides[${index}].bullets[${bulletIndex}]`));
		const notesRaw = typeof slide.notes === "string" ? slide.notes.trim() : "";
		const notes = notesRaw ? clip(notesRaw, MAX_TEXT_LENGTH * 2, `slides[${index}].notes`) : "";
		total += slideTitle.length + notes.length;
		for (const bullet of normalizedBullets) total += bullet.length;
		return { title: slideTitle, bullets: normalizedBullets, notes };
	});
	if (total > MAX_SLIDES_TOTAL_CHARS) {
		throw new OutlineError(`outline text exceeds ${MAX_SLIDES_TOTAL_CHARS} characters in total`);
	}
	return { fileName, title, subtitle, slides, accentColor, aspect };
}
