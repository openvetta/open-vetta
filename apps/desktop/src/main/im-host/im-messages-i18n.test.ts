import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getSystemLocale: () => "en-US", getLocale: () => "en-US" } }));
vi.mock("../config/desktop-config-store.js", () => ({ readConfigSync: () => ({ language: "en" }) }));

import { applyLanguagePreference, initAppLanguage, mainT } from "../i18n/index.js";
import { IM_CHANNEL_DESCRIPTORS, testConnectionPassMessage } from "./channels.js";

const HAN = /[\u4e00-\u9fff]/;

function allValidationMessages(): string[] {
	const { feishu, telegram, slack, discord, signal } = IM_CHANNEL_DESCRIPTORS;
	return [
		feishu.validate?.({ appId: "" }),
		feishu.validate?.({ appId: "cli_a", appSecret: "" }),
		feishu.validate?.({ appId: "bad", appSecret: "s" }),
		telegram.validate?.({ botToken: "" }),
		telegram.validate?.({ botToken: "no-colon" }),
		slack.validate?.({ botToken: "" }),
		slack.validate?.({ botToken: "bad", appToken: "xapp-1" }),
		slack.validate?.({ botToken: "xoxb-1", appToken: "" }),
		slack.validate?.({ botToken: "xoxb-1", appToken: "bad" }),
		discord.validate?.({ botToken: "" }),
		signal.validate?.({ endpoint: "127.0.0.1:8080", account: "+1234567" }),
		signal.validate?.({ endpoint: "http://127.0.0.1:8080" }),
		signal.validate?.({ account: "not-a-number" }),
	].filter((message): message is string => typeof message === "string");
}

describe("IM bridge messages follow the app language", () => {
	beforeEach(() => {
		initAppLanguage();
		applyLanguagePreference("en");
	});

	it("returns English validation errors, with no Chinese text, when the language is English", () => {
		const messages = allValidationMessages();
		expect(messages).toHaveLength(13);
		expect(messages.filter((message) => HAN.test(message))).toEqual([]);
		expect(messages[0]).toBe("App ID is required");
	});

	it("returns the same checks in Chinese when the language is Chinese", () => {
		applyLanguagePreference("zh");
		expect(allValidationMessages().every((message) => HAN.test(message))).toBe(true);
		expect(IM_CHANNEL_DESCRIPTORS.feishu.validate?.({ appId: "" })).toBe("App ID 不能为空");
	});

	it("localizes the passing message too", () => {
		expect(HAN.test(testConnectionPassMessage())).toBe(false);
	});
});

describe("IM bridge and model provider catalogs", () => {
	function leaves(node: unknown, prefix = ""): string[] {
		if (typeof node === "string") return [prefix];
		return Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
			leaves(value, prefix ? `${prefix}.${key}` : key),
		);
	}

	it("keeps the same keys in English and Chinese", async () => {
		const [en, zh] = await Promise.all([
			import("../../shared/i18n/locales/en/main.json"),
			import("../../shared/i18n/locales/zh/main.json"),
		]);
		for (const group of ["imBridge", "modelProvider"] as const) {
			expect(leaves(en[group]).sort()).toEqual(leaves(zh[group]).sort());
		}
	});

	it("resolves every key the IM host and model code ask for", async () => {
		const { readFileSync } = await import("node:fs");
		const sources = ["./index.ts", "./channels.ts", "../models/fetch-models.ts", "../models/probe.ts"].map((file) =>
			readFileSync(new URL(file, import.meta.url), "utf8"),
		);
		const used = new Set<string>();
		for (const source of sources) {
			for (const match of source.matchAll(/mainT\("((?:imBridge|modelProvider)\.[A-Za-z.]+)"/g)) used.add(match[1]);
		}
		// channels.ts builds `imBridge.validation.<key>` through a helper, so those are checked as a group.
		for (const source of sources) {
			for (const match of source.matchAll(/validation\("([A-Za-z]+)"\)/g))
				used.add(`imBridge.validation.${match[1]}`);
		}
		expect(used.size).toBeGreaterThan(20);
		const missing = [...used].filter((key) => mainT(key) === key);
		expect(missing).toEqual([]);
	});
});
