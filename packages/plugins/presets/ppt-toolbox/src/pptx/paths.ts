/**
 * 跨平台路径工具。
 *
 * 插件同时跑在 Windows / macOS / Linux 的渲染进程里：cwd 可能是 `C:\work\deck`
 * 或 `/home/me/deck`，因此拼接文件路径不能硬编码分隔符。这里只做插件真正需要的那几件事，
 * 不引入 node:path（那是主进程模块，渲染进程里不可用）。
 */

const WINDOWS_DRIVE = /^[a-zA-Z]:[\\/]/;
const UNC_PREFIX = /^\\\\/;
const SEPARATORS = /[\\/]+/;

/** 路径里出现反斜杠就按 Windows 习惯拼，其余用正斜杠。 */
export function pathSeparator(path: string): "/" | "\\" {
	return path.includes("\\") ? "\\" : "/";
}

/** 去掉结尾的分隔符；根路径 `/` 与 `C:\` 会留下空串，由调用方还原。 */
export function trimTrailingSeparators(path: string): string {
	return path.replace(/[\\/]+$/, "");
}

/** 以 `base` 的分隔符风格拼上 `name`；`name` 不以分隔符开头，避免拼成双斜杠。 */
export function joinPath(base: string, name: string): string {
	const separator = pathSeparator(base);
	const head = trimTrailingSeparators(base);
	return `${head}${separator}${name.replace(SEPARATORS, "")}`;
}

/** basename，同时认反斜杠与正斜杠，结果不含分隔符。 */
export function baseName(path: string): string {
	const trimmed = trimTrailingSeparators(path);
	const index = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
	return index >= 0 ? trimmed.slice(index + 1) : trimmed;
}

/**
 * 扩展名判断（大小写不敏感：Windows 上 `.PPTX` 与 `.pptx` 是同一个文件）。
 * 点前至少要有一个字符——单独的 `.pptx` 是隐藏文件而不是一份演示文稿，与
 * `normalizeFileName` 对空名字的拒绝保持一致。
 */
export function hasPptxExtension(name: string): boolean {
	return /.+\.pptx$/i.test(name.trim());
}

/**
 * 宿主 `previewFile` / `ctx.fs` 要的是绝对路径：POSIX 的 `/x`、Windows 的 `C:\x` 或
 * UNC 的 `\\server\share\x`，以及远程项目的 `ssh://` 伪 URI。相对路径在边界上直接拒。
 */
export function isAbsolutePath(path: string): boolean {
	return (
		path.startsWith("/") ||
		WINDOWS_DRIVE.test(path) ||
		UNC_PREFIX.test(path) ||
		path.startsWith("ssh://")
	);
}
