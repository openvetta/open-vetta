import { getSiteOrigin } from "../site";

export const SEARCH_ENGINE_USER_AGENTS = [
	"Googlebot",
	"Bingbot",
	"DuckDuckBot",
	"BraveBot",
	"Applebot",
] as const;

export const AI_SEARCH_USER_AGENTS = [
	"GPTBot",
	"OAI-SearchBot",
	"ChatGPT-User",
	"ClaudeBot",
	"Claude-SearchBot",
	"Claude-User",
	"PerplexityBot",
	"Perplexity-User",
	"Google-Extended",
	"Google-CloudVertexBot",
	"Applebot-Extended",
	"CCBot",
] as const;

export interface RobotsConfig {
	rules: Array<{
		userAgent: string | string[];
		allow: string;
		disallow?: string[];
	}>;
	sitemap: string;
	host: string;
}

export function buildRobotsConfig(origin = getSiteOrigin()): RobotsConfig {
	return {
		rules: [
			{
				userAgent: "*",
				allow: "/",
				disallow: ["/api/"],
			},
			{
				userAgent: [...AI_SEARCH_USER_AGENTS],
				allow: "/",
				disallow: ["/api/"],
			},
			{
				userAgent: [...SEARCH_ENGINE_USER_AGENTS],
				allow: "/",
				disallow: ["/api/"],
			},
		],
		sitemap: `${origin}/sitemap.xml`,
		host: origin,
	};
}
