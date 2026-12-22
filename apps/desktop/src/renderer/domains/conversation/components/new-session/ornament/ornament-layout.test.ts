import { describe, expect, it } from "vitest";
import { ORNAMENT_MIN_SLOT_WIDTH } from "../constants";
import {
	MARIO_FOOTPRINT,
	ORNAMENT_SAFE_GAP,
	ornamentReservedWidth,
	PLUGIN_ORNAMENT_RIGHT_OFFSET,
	VIVI_FOOTPRINT,
} from "./ornament-layout";

const pluginOrnament = {
	kind: "plugin",
	id: "demo/cat",
	pluginName: "Demo",
	item: {
		id: "demo/cat",
		pluginName: "Demo",
		label: "Cat",
		image: { light: "./light.png", dark: "./dark.png" },
		width: 200,
		overlap: 0,
	},
} as const;

describe("ornamentReservedWidth", () => {
	it("未选装饰件或插件列表未到时不需要为右侧留空", () => {
		expect(ornamentReservedWidth({ kind: "builtin", id: "none" }, 672)).toBe(0);
		expect(ornamentReservedWidth({ kind: "pending", id: "demo/cat" }, 672)).toBe(0);
	});

	it.each(["vivi", "vivi-winter"] as const)("%s 可见时按素材宽 + 右缩进 + 安全间距预留", (id) => {
		expect(ornamentReservedWidth({ kind: "builtin", id }, 672)).toBe(
			VIVI_FOOTPRINT.width + VIVI_FOOTPRINT.rightOffset + ORNAMENT_SAFE_GAP,
		);
	});

	it("马里奥可见时按它自己的宽度与门槛预留", () => {
		expect(ornamentReservedWidth({ kind: "builtin", id: "mario" }, 672)).toBe(
			MARIO_FOOTPRINT.width + MARIO_FOOTPRINT.rightOffset + ORNAMENT_SAFE_GAP,
		);
		expect(ornamentReservedWidth({ kind: "builtin", id: "mario" }, MARIO_FOOTPRINT.minSlotWidth - 1)).toBe(0);
	});

	it("插件装饰件按清单里的宽度预留", () => {
		expect(ornamentReservedWidth(pluginOrnament, 672)).toBe(200 + PLUGIN_ORNAMENT_RIGHT_OFFSET + ORNAMENT_SAFE_GAP);
	});

	it("插槽未测量或窄到装饰件收起时不预留，避免白白挤掉 chip 的空间", () => {
		expect(ornamentReservedWidth({ kind: "builtin", id: "vivi" }, null)).toBe(0);
		expect(ornamentReservedWidth({ kind: "builtin", id: "vivi" }, ORNAMENT_MIN_SLOT_WIDTH - 1)).toBe(0);
	});
});
