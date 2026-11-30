import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { stripReleaseNoteHeader } from "../shared/release-note-header.js";
import { type ReleaseNoteLanguage, selectReleaseNoteLanguage } from "../shared/release-note-language.js";

export { stripReleaseNoteHeader };

const IMAGE_MIME: Record<string, string> = {
	".webp": "image/webp",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".avif": "image/avif",
};

/**
 * 开发态预览配图：发版前 Release 附件还不存在，地址必然 404。本地暂存目录
 * （.github/release-notes/images/v<版本>/）里有同名文件时，内嵌成 data URL 直接显示。
 */
export function inlineStagedReleaseImages(markdown: string, version: string, imagesDir: string): string {
	const prefix = `https://github.com/openvetta/open-vetta/releases/download/v${version}/`;
	return markdown.replace(/\]\((https:\/\/[^\s)]+)\)/g, (match, url: string) => {
		if (!url.startsWith(prefix)) return match;
		const name = url.slice(prefix.length);
		const mime = IMAGE_MIME[extname(name).toLowerCase()];
		const file = join(imagesDir, name);
		if (!mime || name.includes("/") || !existsSync(file)) return match;
		try {
			return `](data:${mime};base64,${readFileSync(file).toString("base64")})`;
		} catch {
			return match;
		}
	});
}

/**
 * 当前版本的发布说明（Markdown，已去掉标题，只留界面语言对应的一段）。
 * 打包后由 prepare-pack 放进 Resources/release-notes/；开发态直接读仓库里的
 * .github/release-notes（cwd 为 apps/desktop）。找不到或为空时返回 undefined。
 */
export function readCurrentReleaseNote(options: {
	readonly version: string;
	readonly isPackaged: boolean;
	readonly resourcesPath: string;
	readonly cwd: string;
	readonly language: ReleaseNoteLanguage;
}): string | undefined {
	const fileName = `v${options.version}.md`;
	const filePath = options.isPackaged
		? join(options.resourcesPath, "release-notes", fileName)
		: join(options.cwd, "..", "..", ".github", "release-notes", fileName);
	if (!existsSync(filePath)) return undefined;
	try {
		const markdown = stripReleaseNoteHeader(
			selectReleaseNoteLanguage(readFileSync(filePath, "utf-8"), options.language),
		);
		if (!markdown) return undefined;
		if (options.isPackaged) return markdown;
		const imagesDir = join(options.cwd, "..", "..", ".github", "release-notes", "images", `v${options.version}`);
		return inlineStagedReleaseImages(markdown, options.version, imagesDir);
	} catch {
		return undefined;
	}
}
