import type { Metadata } from "next";
import { localeConfig, type DocsLanguage } from "../i18n";
import { getLocalizedSite, getSiteOrigin, site, toAbsoluteUrl, toCanonicalPath, toMarkdownPath } from "../site";

export interface PageMetadataInput {
	title: string;
	description?: string;
	path: string;
	isHome: boolean;
	locale?: DocsLanguage;
}

const MIN_META_DESCRIPTION_LENGTH = 70;
const MAX_META_DESCRIPTION_LENGTH = 160;

const SEO_TITLES: Record<DocsLanguage, { home: string; suffix: string; descriptionTail: string }> = {
	zh: {
		home: "Vetta 文档 — Open Vetta 开源本地优先桌面 AI Agent 官方使用指南",
		suffix: "Open Vetta 开源桌面 AI Agent 文档",
		descriptionTail: "阅读 Open Vetta 开源本地优先桌面 AI Agent 官方文档，了解本地大模型、BYOK、MCP 与工作流配置。",
	},
	en: {
		home: "Open Vetta Docs — Local-First Open-Source Desktop AI Agent Guide",
		suffix: "Open Vetta Desktop AI Agent Docs",
		descriptionTail: "Official Open Vetta docs for the local-first open-source desktop AI agent (BYOK, local LLMs, MCP).",
	},
};

export function enrichDocsDescription(raw: string | undefined, language: DocsLanguage): string {
	const localized = getLocalizedSite(language);
	const base = raw?.trim() || localized.description;
	if (base.length >= MIN_META_DESCRIPTION_LENGTH) return base;
	const sep = language === "zh" ? (/[。！？.!?]$/.test(base) ? "" : "。") : /[.!?]$/.test(base) ? " " : ". ";
	const combined = `${base}${sep}${SEO_TITLES[language].descriptionTail}`;
	if (combined.length <= MAX_META_DESCRIPTION_LENGTH) return combined;
	return `${combined.slice(0, MAX_META_DESCRIPTION_LENGTH - 1).trimEnd()}…`;
}

function socialImages(origin = getSiteOrigin()) {
	return [
		{
			url: toAbsoluteUrl(site.ogImagePath, origin),
			width: 1200,
			height: 630,
			alt: `${site.name} Documentation`,
		},
	];
}

export function buildRootMetadata(origin = getSiteOrigin()): Metadata {
	return {
		metadataBase: new URL(origin),
		title: {
			default: SEO_TITLES.zh.home,
			template: `%s | ${SEO_TITLES.zh.suffix}`,
		},
		description: site.description,
		applicationName: site.name,
		authors: [{ name: site.name, url: site.marketingUrl }],
		creator: site.name,
		publisher: site.name,
		category: "technology",
		robots: {
			index: true,
			follow: true,
			"max-image-preview": "large",
			"max-snippet": -1,
			"max-video-preview": -1,
			googleBot: {
				index: true,
				follow: true,
				"max-image-preview": "large",
				"max-snippet": -1,
				"max-video-preview": -1,
			},
		},
		icons: {
			icon: "/favicon.svg",
			apple: site.logoPath,
		},
		openGraph: {
			type: "website",
			locale: site.openGraphLocale,
			siteName: site.title,
			title: SEO_TITLES.zh.home,
			description: site.description,
			url: "/",
			images: socialImages(origin),
		},
		twitter: {
			card: "summary_large_image",
			title: SEO_TITLES.zh.home,
			description: site.description,
			images: [toAbsoluteUrl(site.ogImagePath, origin)],
		},
	};
}

export function buildPageMetadata(input: PageMetadataInput): Metadata {
	const language = input.locale ?? "zh";
	const localized = getLocalizedSite(language);
	const seo = SEO_TITLES[language];
	const path = toCanonicalPath(input.path);
	const title = input.isHome
		? { absolute: seo.home }
		: localeConfig[language].articleTitleFormat === "qualified"
			? { absolute: `${input.title} | ${seo.suffix}` }
			: input.title;
	const displayTitle = input.isHome ? seo.home : input.title;
	const description = enrichDocsDescription(input.description, language);
	const markdownPath = input.isHome ? undefined : toMarkdownPath(path);
	const origin = getSiteOrigin();

	return {
		title,
		description,
		alternates: {
			canonical: path,
			types: markdownPath ? { "text/markdown": markdownPath } : undefined,
		},
		openGraph: {
			type: input.isHome ? "website" : "article",
			locale: localeConfig[language].openGraphLocale,
			siteName: localized.title,
			url: path,
			title: displayTitle,
			description,
			images: socialImages(origin),
		},
		twitter: {
			card: "summary_large_image",
			title: displayTitle,
			description,
			images: [toAbsoluteUrl(site.ogImagePath, origin)],
		},
	};
}

export function buildMarkdownAlternateUrl(path: string, origin = getSiteOrigin()): string {
	return toAbsoluteUrl(toMarkdownPath(path), origin);
}
