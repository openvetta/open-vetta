export function resolveBuildResourceFilters(families) {
	const filters = new Set(["pet/**/*", "app-icons/*.png"]);
	if (families.has("darwin")) {
		filters.add("icon.icns");
		filters.add("icon.png");
		filters.add("icon-dock.png");
		filters.add("tray/mac/*.png");
	}
	if (families.has("linux")) {
		filters.add("icon.png");
	}
	if (families.has("win32")) {
		filters.add("icon.ico");
		// file-transfer.ts 使用 PNG 作为可缩放的原生拖拽图标。
		filters.add("icon.png");
		// app-icon-service.ts 出厂图标回退时读它；托盘图标也是从 app-icons 的母版派生的。
		filters.add("icon.icon/**/*");
		filters.add("tray/win/*.ico");
		// Windows 的 SSH_ASKPASS 必须是真 .exe，见 src/main/ssh/askpass-forwarder。
		filters.add("askpass/*.exe");
	}
	return [...filters];
}
