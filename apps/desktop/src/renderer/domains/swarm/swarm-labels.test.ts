import i18next from "i18next";
import { describe, expect, it } from "vitest";
import { resources } from "@/shared/i18n/resources";
import {
	createSwarmEndStageLabels,
	createSwarmLabels,
	createSwarmRestartStageLabels,
	createSwarmSpendLimitStageLabels,
} from "./swarm-labels";

async function labelsIn(language: "zh" | "en") {
	const i18n = i18next.createInstance();
	await i18n.init({ lng: language, fallbackLng: "zh", resources, ns: ["swarm"], defaultNS: "swarm" });
	const t = i18n.getFixedT(language, "swarm");
	return {
		labels: createSwarmLabels(t),
		end: createSwarmEndStageLabels(t),
		restart: createSwarmRestartStageLabels(t),
		spend: createSwarmSpendLimitStageLabels(t),
	};
}

describe("swarm labels", () => {
	it("reads the copy table from ui.md in Chinese", async () => {
		const { labels, end, restart } = await labelsIn("zh");
		expect(labels.state).toEqual({
			working: "工作中",
			waiting: "等待中",
			idle: "空闲",
			queued: "排队中",
			blocked: "受阻",
			retired: "已退役",
			paused: "已暂停",
		});
		expect(labels.coordinator).toBe("蜂后");
		expect(labels.coordinatorState).toEqual({ thinking: "思考中", standby: "待命" });
		expect([labels.viewOverview, labels.viewBoard, labels.viewHive]).toEqual(["概览", "留言板", "蜂巢图"]);
		expect(labels.summary(6, 3, "$1.27")).toBe("6 个工蜂 · 3 个在忙 · $1.27");
		expect(labels.summaryPaused(6)).toBe("已暂停 · 6 个工蜂 · 改动都还在");
		expect(labels.retiredGroup(2)).toBe("已退役 2");
		expect(labels.intent).toEqual({ question: "问", reply: "回复", inform: "告知" });
		expect(labels.waitingDetail("claude -p", 12)).toBe("claude -p · 12 分");
		expect(labels.retry(1, 2)).toBe("重试 1/2");
		expect(labels.blockedConflict(2)).toBe("同步冲突 · 2 个文件");
		expect(labels.beeName("@api", "等待中", "claude -p · 12 分")).toBe("@api，等待中：claude -p · 12 分");
		expect(end.title(3)).toBe("3 个工蜂还有改动没落地");
		expect(end.files(3)).toBe("3 个文件未落地");
		expect(labels.unlanded(1)).toBe("1 个文件未落地");
		expect(restart.unfinished(2)).toBe("2 个工蜂没做完");
	});

	it("reads the same table in English, with plurals", async () => {
		const { labels, end, spend } = await labelsIn("en");
		expect(labels.state.waiting).toBe("Waiting");
		expect(labels.summary(6, 3, "$1.27")).toBe("6 workers · 3 busy · $1.27");
		expect(labels.summaryPaused(6)).toBe("Paused · 6 workers · all changes kept");
		expect(labels.retiredGroup(2)).toBe("Retired (2)");
		expect(labels.intent).toEqual({ question: "Asked", reply: "Replied", inform: "FYI" });
		expect(labels.blockedConflict(1)).toBe("Sync conflict · 1 file");
		expect(labels.blockedConflict(2)).toBe("Sync conflict · 2 files");
		expect(labels.newPosts(1)).toBe("1 new post");
		expect(labels.system({ kind: "landed", worker: "parser", files: 3, verdict: "none" })).toBe(
			"Queen landed @parser's changes · 3 files",
		);
		expect(labels.system({ kind: "landed", worker: "parser", files: 3, verdict: "outdated" })).toBe(
			"Queen landed @parser's changes · 3 files · changed since verified",
		);
		expect(labels.system({ kind: "directive", worker: "api", excerpt: "keep the old column" })).toBe(
			"You messaged @api directly: keep the old column",
		);
		expect(end.files(3)).toBe("3 files not landed");
		expect(labels.unlanded(1)).toBe("1 file not landed");
		expect(spend.acknowledge).toBe("Got it");
	});

	it("has the same keys in both languages", () => {
		const keys = (value: unknown, prefix = ""): string[] =>
			value && typeof value === "object"
				? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`))
				: [prefix.slice(0, -1).replace(/_(one|other)$/, "")];
		expect(new Set(keys(resources.en.swarm))).toEqual(new Set(keys(resources.zh.swarm)));
	});
});
