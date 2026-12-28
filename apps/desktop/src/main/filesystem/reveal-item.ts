import { access } from "node:fs/promises";

/**
 * 在系统文件管理器里定位一个本机路径，返回路径是否存在。
 *
 * 系统调用遇到不存在的路径会静默无反应，所以先确认存在。这里只定位、不读内容，
 * 不套用 `fs.stat` 的项目目录限制：消息里的文件常在项目之外（桌面、下载目录）。
 */
export async function revealItemInFolder(fullPath: string, reveal: (path: string) => void): Promise<boolean> {
	try {
		await access(fullPath);
	} catch {
		return false;
	}
	reveal(fullPath);
	return true;
}
