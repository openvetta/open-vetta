import { homedir } from "node:os";
import { posix, win32 } from "node:path";

export interface IdentityPathOptions {
	/** 测试注入；默认当前平台。 */
	platform?: NodeJS.Platform;
	/** 测试注入；默认 os.homedir()。 */
	homeDir?: string;
}

/** 剥掉整串包裹的成对引号：粘贴路径时常见，引号本身不该是文件名的一部分。 */
export function stripMatchingQuotes(value: string): string {
	if (value.length < 2) return value;
	const first = value[0];
	if ((first === '"' || first === "'") && value[value.length - 1] === first) {
		return value.slice(1, -1);
	}
	return value;
}

/**
 * 展开用户填写的家目录写法（`~`、`~/`、`~\`、`%USERPROFILE%`，大小写不敏感）。
 *
 * 只处理开头，其余字符原样保留——空格、Unicode 与 shell 元字符都不做转义或展开：
 * 这个值最终作为 `ssh -i` 的单个 argv 参数，不经过 shell 解释。
 * 成对包裹的引号会先剥掉，避免把引号当作文件名的一部分。
 *
 * 检查、保存与连接必须共用这一份规则：OpenSSH 只把 `~` 展开成家目录，不认
 * `%USERPROFILE%`，也不剥引号；宿主若只在检查时展开，用户会看到「可用」而
 * 连接拿到另一条路径。
 */
export function expandIdentityPath(raw: string, options: IdentityPathOptions = {}): string {
	const platform = options.platform ?? process.platform;
	const home = options.homeDir ?? homedir();
	const pathApi = platform === "win32" ? win32 : posix;
	const value = stripMatchingQuotes(raw.trim());
	if (value === "~") return home;
	if (value.startsWith("~/") || value.startsWith("~\\")) {
		const rest = value.slice(2);
		return rest.length === 0 ? home : pathApi.join(home, rest);
	}
	if (/^%USERPROFILE%(?:[\\/]|$)/i.test(value)) {
		const rest = value.slice("%USERPROFILE%".length).replace(/^[\\/]/, "");
		return rest.length === 0 ? home : pathApi.join(home, rest);
	}
	return value;
}

/** 展开家目录写法后解析为当前平台的绝对路径；空串返回空串。 */
export function resolveIdentityPath(raw: string, options: IdentityPathOptions = {}): string {
	const platform = options.platform ?? process.platform;
	const pathApi = platform === "win32" ? win32 : posix;
	const expanded = expandIdentityPath(raw, options);
	return expanded.length === 0 ? "" : pathApi.resolve(expanded);
}
