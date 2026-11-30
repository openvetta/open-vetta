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
		filters.add("tray/win/*.ico");
	}
	return [...filters];
}
