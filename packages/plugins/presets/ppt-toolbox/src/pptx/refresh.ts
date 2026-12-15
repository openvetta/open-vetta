/**
 * 面板与工具之间的刷新信号。
 *
 * 工具在同一个渲染进程里写完文件，直接派发一个 window 事件让已挂载的面板重扫目录；
 * 比分轮询磁盘便宜，也不需要把定时器留在后台。非浏览器环境（测试 / CLI 宿主）下静默跳过。
 */
export const PPT_TOOLBOX_REFRESH_EVENT = "ppt-toolbox:refresh";

export function emitPptToolboxRefresh(): void {
	if (typeof window === "undefined") return;
	window.dispatchEvent(new Event(PPT_TOOLBOX_REFRESH_EVENT));
}
