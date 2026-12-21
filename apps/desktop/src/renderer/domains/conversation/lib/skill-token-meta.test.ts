import type { SkillInfo } from "@preload/api";
import { describe, expect, it } from "vitest";
import { buildSkillTokenMetaMap } from "./skill-token-meta";

const publishAbility: SkillInfo = {
	name: "publish-ability",
	alias: "发布能力",
	description: "",
	source: "market",
	type: "skill",
};

describe("buildSkillTokenMetaMap", () => {
	it("把 slug 解析成命令区那份别名与图标", () => {
		const map = buildSkillTokenMetaMap([publishAbility], new Map([["skill:publish-ability", "solar:rocket-2-bold"]]));
		expect(map.get("skill:publish-ability")).toEqual({ label: "发布能力", icon: "solar:rocket-2-bold" });
	});

	it("没有别名 / 图标时回退成 slug + 默认图", () => {
		const map = buildSkillTokenMetaMap([{ ...publishAbility, alias: undefined }], new Map());
		expect(map.get("skill:publish-ability")).toEqual({ label: "publish-ability" });
	});

	it("展示名只改变 token 文案，不改变稳定键", () => {
		const map = buildSkillTokenMetaMap(
			[{ ...publishAbility, presentation: { displayName: "Vetta 设计" } }],
			new Map(),
		);
		expect(map.get("skill:publish-ability")?.label).toBe("Vetta 设计");
	});

	it("内置 skill 的图标走 renderer 静态资源", () => {
		const map = buildSkillTokenMetaMap(
			[{ ...publishAbility, name: "install-ability", source: "builtin" }],
			new Map(),
		);
		expect(map.get("skill:install-ability")?.icon).toBe("./skills/install-ability.png");
	});

	it("插件 skill 用列表自带的宿主插件 icon", () => {
		const icon = "vetta-plugin://vetta-ui-design/versions/0.1.0/icon.png?v=0.1.0";
		const map = buildSkillTokenMetaMap(
			[{ name: "vetta-ui-design", description: "", source: "plugin", type: "skill", icon }],
			new Map(),
		);
		expect(map.get("skill:vetta-ui-design")).toEqual({ label: "vetta-ui-design", icon });
	});

	it("本地 Skill 或 Provider 图标优先于市场目录，避免离线恢复后换图", () => {
		const map = buildSkillTokenMetaMap(
			[
				{
					name: "vetta-ui-design",
					description: "",
					source: "plugin",
					type: "skill",
					icon: "vetta-plugin://vetta-ui-design/icon.png",
				},
			],
			new Map([["skill:vetta-ui-design", "solar:layers-bold"]]),
		);
		expect(map.get("skill:vetta-ui-design")?.icon).toBe("vetta-plugin://vetta-ui-design/icon.png");
	});

	it("蜂巢技能画蜜蜂：用户的是色板色工蜂，内置「蜂巢」是蜜金蜂后，盖过市场与内置图标", () => {
		const map = buildSkillTokenMetaMap(
			[
				{ ...publishAbility, name: "relay", source: "user", swarm: { color: 1 } },
				{ ...publishAbility, name: "swarm", source: "builtin", swarm: { color: 0 } },
			],
			new Map([["skill:relay", "solar:rocket-2-bold"]]),
		);
		const svg = (name: string) =>
			decodeURIComponent(map.get(`skill:${name}`)?.icon?.replace("data:image/svg+xml,", "") ?? "");
		expect(svg("relay")).toContain('fill="#22C7E8"');
		expect(svg("swarm")).toContain('fill="#F5B82E"');
		expect(svg("swarm")).not.toBe(svg("relay").replaceAll("#22C7E8", "#F5B82E"));
	});
});
