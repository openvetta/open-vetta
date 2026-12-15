import { unzip, type UnzipFileInfo } from "fflate";

/**
 * 从 .pptx 字节里提取每页文字，供 agent 读已有演示文稿后再改写。
 *
 * 只解压 `ppt/slides/slideN.xml` 与 `ppt/notesSlides/notesSlideN.xml`：媒体与主题
 * 一律不进内存，一个 200 MB 的演示文稿也只按文字量计费。fflate 是纯 JS 的解压实现，
 * 比 jsZip 轻一个数量级，也不需要 readable-stream 那套 Node 垫片。
 */

export interface ReadSlide {
	index: number;
	title: string;
	bullets: string[];
	notes: string;
}

export interface ReadPresentation {
	slides: ReadSlide[];
	slideCount: number;
}

/** 与 office-viewer 的预览同量级：畸形压缩包不该把渲染进程内存打满。 */
export const ZIP_LIMITS = { maxEntries: 20_000, maxTotalUncompressedBytes: 256 * 1024 * 1024 } as const;
const MAX_SLIDES = 500;

const SLIDE_FILE = /^ppt\/slides\/slide(\d+)\.xml$/;
const NOTES_FILE = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/;
/** 段落边界；`<a:p>` 之间分段，同一段内的 `<a:t>` 片段要拼回一行。 */
const PARAGRAPH = /<a:p[\s>][\s\S]*?<\/a:p>|<a:p\/>/g;
const TEXT_RUN = /<a:t>([\s\S]*?)<\/a:t>|<a:t\/>/g;

export function decodeBase64(base64: string): Uint8Array {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

/** XML 实体还原；pptx 里合法的只有这五种预定义实体加数字实体。 */
export function decodeXmlEntities(text: string): string {
	return text
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
		.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
		.replace(/&amp;/g, "&");
}

/** 把一段 `<a:p>` 还原成一行文字；连续的 `<a:t>` 合并，空段落丢弃。 */
export function paragraphText(paragraph: string): string {
	let text = "";
	for (const match of paragraph.matchAll(TEXT_RUN)) {
		if (match[1]) text += decodeXmlEntities(match[1]);
	}
	return text.trim();
}

export function extractSlideText(xml: string): string[] {
	const lines: string[] = [];
	for (const match of xml.matchAll(PARAGRAPH)) {
		const line = paragraphText(match[0]);
		if (line) lines.push(line);
	}
	return lines;
}

/**
 * 解压时只放行需要的条目，并在 filter 里就按声明大小拦下超限压缩包——
 * 那样不必先解压出一个几十 MB 的数组再判断。
 */
async function unzipTextEntries(bytes: Uint8Array): Promise<Record<string, Uint8Array>> {
	let entries = 0;
	let declared = 0;
	return new Promise((resolve, reject) => {
		unzip(
			bytes,
			{
				filter: (file: UnzipFileInfo) => {
					if (!SLIDE_FILE.test(file.name) && !NOTES_FILE.test(file.name)) return false;
					entries += 1;
					declared += file.originalSize;
					if (entries > ZIP_LIMITS.maxEntries) return false;
					return declared <= ZIP_LIMITS.maxTotalUncompressedBytes;
				},
			},
			(error, data) => (error ? reject(error) : resolve(data)),
		);
	});
}

export async function readPptx(bytes: Uint8Array): Promise<ReadPresentation> {
	let files: Record<string, Uint8Array>;
	try {
		files = await unzipTextEntries(bytes);
	} catch (error) {
		throw new Error(`Not a valid pptx archive: ${error instanceof Error ? error.message : String(error)}`);
	}
	const decoder = new TextDecoder("utf-8");
	const slideNames = Object.keys(files)
		.filter((name) => SLIDE_FILE.test(name))
		.sort((left, right) => slideOrder(left) - slideOrder(right));
	if (slideNames.length > MAX_SLIDES) throw new Error(`pptx has too many slides (${slideNames.length})`);
	if (slideNames.length === 0) throw new Error("Not a valid pptx archive: no slides found");

	const text = (name: string): string[] => (files[name] ? extractSlideText(decoder.decode(files[name])) : []);

	const slides: ReadSlide[] = slideNames.map((name, position) => {
		const lines = text(name);
		// 备注页与幻灯片同号；其中的纯数字段是页码占位，不是讲者写的内容。
		const notes = text(`ppt/notesSlides/notesSlide${slideOrder(name)}.xml`).filter((line) => !/^\d+$/.test(line));
		return {
			index: position + 1,
			title: lines[0] ?? "",
			bullets: lines.slice(1),
			notes: notes.join("\n"),
		};
	});
	return { slides, slideCount: slides.length };
}

/** slide2 排在 slide10 之前：按数字而不是字符串排序。 */
function slideOrder(name: string): number {
	return Number(SLIDE_FILE.exec(name)?.[1] ?? 0);
}
