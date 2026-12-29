const MARKDOWN_CONTENT_TYPE = "text/markdown; charset=utf-8";
const EDGE_CACHE_CONTROL = "public, s-maxage=600, stale-while-revalidate=3600";
const NEGOTIATED_CACHE_CONTROL = "private, no-cache";

/**
 * Shared caches key on the URL alone, so only a URL that names its language may
 * be cached there. Otherwise the first visitor's language is served to everyone.
 * Raw Markdown endpoints carry `X-Robots-Tag: noindex` so search engines do not
 * index them as titleless web pages while LLM/AI agents remain free to fetch them.
 */
export function createMarkdownResponse(body: string, { languageInUrl }: { languageInUrl: boolean }): Response {
	return new Response(body, {
		headers: {
			"Content-Type": MARKDOWN_CONTENT_TYPE,
			"X-Robots-Tag": "noindex",
			...(languageInUrl
				? { "Cache-Control": EDGE_CACHE_CONTROL }
				: { "Cache-Control": NEGOTIATED_CACHE_CONTROL, Vary: "Accept-Language, Cookie" }),
		},
	});
}
