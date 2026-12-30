import { readFile } from "node:fs/promises";
import { atomicWriteJSON } from "@vetta/toolkit/atomic-write";
import { app, BrowserWindow, net } from "electron";
import type { SponsorInfo } from "../../preload/api-types/sponsors.js";
import { getApplicationCacheService } from "../cache/application-cache-service.js";
import { getAppLogger } from "../logger.js";
import { getDesktopModelSettingsService } from "../models/model-settings-host.js";
import { toSponsorInfo } from "./sponsor-feed.js";
import { SPONSOR_FEED_URLS, SponsorService } from "./sponsor-service.js";

const CHANGED_CHANNELS = ["vetta:sponsors:changed", "vetta:models:presets-updated"] as const;

let service: SponsorService | undefined;

export function getSponsorService(): SponsorService {
	service ??= createSponsorService();
	return service;
}

export async function listActiveSponsors(): Promise<SponsorInfo[]> {
	const sponsors = await getSponsorService().active();
	if (sponsors.length === 0) return [];
	const { providers } = await getDesktopModelSettingsService().getConfig();
	return sponsors.map((sponsor) => toSponsorInfo(sponsor, providers));
}

function createSponsorService(): SponsorService {
	const log = getAppLogger("sponsors");
	// 开发版可以指向本地生成的配置，发布前预览草稿；这时不读写正式缓存。
	const previewFile = app.isPackaged ? undefined : process.env.VETTA_SPONSORS_FILE?.trim();
	const cachePath = (): string => getApplicationCacheService().namespace("sponsors").path("index.json");
	return new SponsorService({
		urls: previewFile ? [previewFile] : officialDistribution() ? SPONSOR_FEED_URLS : [],
		fetch: previewFile ? async (path) => new Response(await readFile(path)) : (url, init) => net.fetch(url, init),
		readCache: async () =>
			previewFile || !officialDistribution() ? null : JSON.parse(await readFile(cachePath(), "utf8")),
		writeCache: async (value) => {
			if (!previewFile) await atomicWriteJSON(cachePath(), value);
		},
		onChanged: () => {
			for (const window of BrowserWindow.getAllWindows()) {
				if (window.isDestroyed()) continue;
				for (const channel of CHANGED_CHANNELS) window.webContents.send(channel);
			}
		},
		warn: (message, error) => log.warn(message, error),
	});
}

/** 赞助只随官方发行展示；换掉官方市场来源的 fork 不带上它，与社区来源的规则一致。 */
function officialDistribution(): boolean {
	return !process.env.VETTA_OPEN_MARKETPLACE_REPOSITORY?.trim();
}
