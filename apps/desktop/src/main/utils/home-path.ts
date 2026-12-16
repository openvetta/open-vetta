import { expandIdentityPath, type IdentityPathOptions, resolveIdentityPath } from "@vetta/ssh-transport";

export interface HomePathOptions extends IdentityPathOptions {}

/** 展开家目录写法（`~`、`%USERPROFILE%`、成对引号），不改变相对/绝对形式。 */
export function expandHomePath(raw: string, options: HomePathOptions = {}): string {
	return expandIdentityPath(raw, options);
}

/**
 * 展开家目录写法后解析为绝对路径。实现只有一份（`@vetta/ssh-transport`）：检查、
 * 保存与 `ssh -i` 必须指向同一个文件，规则分散就会漂移。
 */
export function resolveHomePath(raw: string, options: HomePathOptions = {}): string {
	return resolveIdentityPath(raw, options);
}
