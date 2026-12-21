import { describe, expect, it } from "vitest";
import { compareLaunchTipsVersions, selectLatestLaunchTips, selectLaunchTipsForUpdate } from "./select";
import type { LaunchTipsDefinition } from "./types";

const slide = { id: "s", component: () => null };
const definitions: LaunchTipsDefinition[] = [
	{ version: "0.6.10", level: "normal", slides: [slide] },
	{ version: "0.6.9", level: "strong", slides: [slide] },
	{ version: "0.6.12", level: "normal", slides: [] },
];

describe("compareLaunchTipsVersions", () => {
	it("按数字段比较版本号", () => {
		expect(compareLaunchTipsVersions("0.6.10", "0.6.9")).toBeGreaterThan(0);
		expect(compareLaunchTipsVersions("0.6.9", "0.6.10")).toBeLessThan(0);
		expect(compareLaunchTipsVersions("0.6.10", "0.6.10")).toBe(0);
	});
});

describe("selectLaunchTipsForUpdate", () => {
	it("只取区间内最新的一组，忽略已看过和高于当前版本的提示", () => {
		expect(selectLaunchTipsForUpdate(definitions, "0.6.8", "0.6.10")?.version).toBe("0.6.10");
		expect(selectLaunchTipsForUpdate(definitions, "0.6.9", "0.6.10")?.version).toBe("0.6.10");
		expect(selectLaunchTipsForUpdate(definitions, "0.6.10", "0.6.11")).toBeUndefined();
	});

	it("跳过没有内容的提示组", () => {
		expect(selectLaunchTipsForUpdate(definitions, "0.6.11", "0.6.12")).toBeUndefined();
	});
});

describe("selectLatestLaunchTips", () => {
	it("返回不高于当前版本的最新一组", () => {
		expect(selectLatestLaunchTips(definitions, "0.6.10")?.version).toBe("0.6.10");
		expect(selectLatestLaunchTips(definitions, "0.6.9")?.version).toBe("0.6.9");
		expect(selectLatestLaunchTips(definitions, "0.6.8")).toBeUndefined();
	});
});
