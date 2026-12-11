import type { ButtonGroupVariant } from "@vetta-org/ui/button-group";
import { detectKbdPlatform, type VettaKbdPlatform } from "./kbd-keys";

/**
 * 侧边栏底部与标题栏右侧这两处常驻按钮组的外观。
 * Windows / Linux 的窗口底是不透明平涂，常驻的胶囊底贴在纯色墙面上会显得像一块贴片，
 * 所以那里用幽灵按钮组，只有悬停 / 选中项有底色；玻璃只在 macOS 上好看（openvetta/open-vetta#88）。
 */
export function chromeButtonGroupVariantFor(platform: VettaKbdPlatform): ButtonGroupVariant {
	return platform === "mac" ? "glass" : "ghost";
}

export const chromeButtonGroupVariant: ButtonGroupVariant = chromeButtonGroupVariantFor(detectKbdPlatform());
