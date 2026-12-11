import type { ButtonGroupVariant } from "@vetta-org/ui/button-group";
import { detectKbdPlatform, type VettaKbdPlatform } from "./kbd-keys";

/**
 * 侧边栏底部按钮组（工作空间切换与设置入口）的外观：macOS 用玻璃，Windows / Linux 用幽灵，
 * 只有悬停 / 选中项有底色——侧边栏墙面是不透明平涂，常驻的胶囊底贴在上面像一块贴片（openvetta/open-vetta#88）。
 * 其余按钮组一律传 `glass`：非 mac 上由应用样式按扁平画（见 apps/desktop 的 styles.css）。
 */
export function sidebarButtonGroupVariantFor(platform: VettaKbdPlatform): ButtonGroupVariant {
	return platform === "mac" ? "glass" : "ghost";
}

export const sidebarButtonGroupVariant: ButtonGroupVariant = sidebarButtonGroupVariantFor(detectKbdPlatform());
