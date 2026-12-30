import type { SponsorInfo, SponsorPlacement, SponsorText } from "../../preload/api-types/sponsors.js";

const SCHEMA_VERSION = 1;
const PLACEMENTS: readonly SponsorPlacement[] = ["provider-card", "update", "welcome"];
const PROVIDER_APIS = ["openai-completions", "openai-responses", "anthropic-messages"] as const;
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_PATTERN = /^data:image\/(?:svg\+xml|png);base64,[A-Za-z0-9+/]+=*$/;
const MAX_IMAGE_LENGTH = 100_000;
/** 启用后会随配置写进 models.json，比 Logo 收得更紧。 */
const MAX_ICON_LENGTH = 12_000;

export interface SponsorProvider {
	readonly id: string;
	readonly name: string;
	readonly api: (typeof PROVIDER_APIS)[number];
	readonly baseUrl: string;
	readonly url: string;
	readonly icon: string;
}

export interface Sponsor extends Omit<SponsorInfo, "configured"> {
	readonly startsAt: number;
	readonly endsAt: number;
	readonly provider?: SponsorProvider;
}

type ConfiguredProviders = Readonly<Record<string, { readonly baseUrl?: string }>>;

/**
 * 解析 vetta-community 发布的赞助配置。单个赞助商写错只丢它自己；
 * 整份读不懂（格式版本更高或不是配置）返回 null，由调用方保留上一份。
 */
export function parseSponsorFeed(value: unknown): Sponsor[] | null {
	if (!isRecord(value) || value.schemaVersion !== SCHEMA_VERSION || !Array.isArray(value.sponsors)) return null;
	const seen = new Set<string>();
	return value.sponsors.flatMap((entry) => {
		const sponsor = parseSponsor(entry);
		if (!sponsor || seen.has(sponsor.id)) return [];
		seen.add(sponsor.id);
		return [sponsor];
	});
}

export function isSponsorActive(sponsor: Sponsor, now: number): boolean {
	return sponsor.startsAt <= now && now < sponsor.endsAt;
}

export function toSponsorInfo(sponsor: Sponsor, providers: ConfiguredProviders): SponsorInfo {
	const { startsAt: _startsAt, endsAt: _endsAt, provider, ...info } = sponsor;
	return { ...info, configured: provider ? isProviderConfigured(provider, providers) : false };
}

/** 从内置列表启用的，或者自己手动填了同一家地址的，都算已配置。 */
function isProviderConfigured(provider: SponsorProvider, providers: ConfiguredProviders): boolean {
	const host = hostOf(provider.baseUrl);
	return Object.entries(providers).some(
		([id, configured]) => id === provider.id || (configured.baseUrl ? hostOf(configured.baseUrl) === host : false),
	);
}

function parseSponsor(value: unknown): Sponsor | null {
	if (!isRecord(value) || !isId(value.id) || !isText(value.name)) return null;
	const startsAt = parseTime(value.startsAt);
	const endsAt = parseTime(value.endsAt);
	const tagline = parseText(value.tagline);
	const description = parseText(value.description);
	const offer = parseText(value.offer);
	if (startsAt === null || endsAt === null || startsAt >= endsAt || !tagline || !description) return null;
	if (!isRecord(value.logo)) return null;
	const { light, dark } = value.logo;
	if (!isImage(light, MAX_IMAGE_LENGTH) || !isImage(dark, MAX_IMAGE_LENGTH)) return null;
	const provider = parseProvider(value.provider);
	return {
		id: value.id,
		name: value.name,
		startsAt,
		endsAt,
		tagline,
		description,
		...(offer ? { offer } : {}),
		logo: { light, dark },
		links: parseLinks(value.placements),
		...(provider ? { provider } : {}),
	};
}

function parseLinks(value: unknown): Sponsor["links"] {
	const links: Sponsor["links"] = {};
	if (!isRecord(value)) return links;
	for (const placement of PLACEMENTS) {
		const entry = value[placement];
		if (isRecord(entry) && isHttpsUrl(entry.url)) links[placement] = entry.url;
	}
	return links;
}

function parseProvider(value: unknown): SponsorProvider | null {
	if (!isRecord(value) || !isId(value.id) || !isText(value.name)) return null;
	const api = PROVIDER_APIS.find((candidate) => candidate === value.api);
	if (!api || !isHttpsUrl(value.baseUrl) || !isHttpsUrl(value.url) || !isImage(value.icon, MAX_ICON_LENGTH))
		return null;
	return { id: value.id, name: value.name, api, baseUrl: value.baseUrl, url: value.url, icon: value.icon };
}

function parseText(value: unknown): SponsorText | null {
	return isRecord(value) && isText(value.zh) && isText(value.en) ? { zh: value.zh, en: value.en } : null;
}

function parseTime(value: unknown): number | null {
	const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
	return Number.isNaN(time) ? null : time;
}

function hostOf(url: string): string | null {
	return URL.canParse(url) ? new URL(url).hostname : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isText(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "";
}

function isId(value: unknown): value is string {
	return typeof value === "string" && ID_PATTERN.test(value);
}

function isImage(value: unknown, maxLength: number): value is string {
	return typeof value === "string" && value.length <= maxLength && IMAGE_PATTERN.test(value);
}

function isHttpsUrl(value: unknown): value is string {
	if (typeof value !== "string" || !URL.canParse(value)) return false;
	const url = new URL(value);
	return url.protocol === "https:" && !url.username && !url.password;
}
