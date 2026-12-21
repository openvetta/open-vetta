// @vitest-environment jsdom
/** 刚建好的技能（例如 Agent 写的蜂巢技能）发出去后，时间线里的技能标记不用重启就能认出它、画上蜜蜂。 */
import type { SkillInfo } from "@preload/api";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { useSkillTokenMeta } from "./useSkillTokenMeta";

it("技能目录变化后重新解析标记的名字与图标", async () => {
	let skills: SkillInfo[] = [];
	let notifyChanged = (): void => undefined;
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			abilities: { listOpenMarketplaces: async () => null },
			skills: {
				list: async () => skills,
				onChanged: (handler: () => void) => {
					notifyChanged = handler;
					return () => undefined;
				},
			},
		},
	});

	const { result } = renderHook(() => useSkillTokenMeta());
	await waitFor(() => expect(result.current("skill", "relay")).toBeUndefined());

	skills = [{ name: "relay", alias: "接力", description: "", type: "skill", source: "user", swarm: { color: 1 } }];
	act(() => notifyChanged());

	await waitFor(() => expect(result.current("skill", "relay")?.label).toBe("接力"));
	expect(decodeURIComponent(result.current("skill", "relay")?.icon ?? "")).toContain('fill="#22C7E8"');
});
