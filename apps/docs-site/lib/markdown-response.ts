const MARKDOWN_CONTENT_TYPE = "text/markdown; charset=utf-8";
const EDGE_CACHE_CONTROL = "public, s-maxage=600, stale-while-revalidate=3600";
const NEGOTIATED_CACHE_CONTROL = "private, no-cache";

export interface MarkdownResponseOptions {
	languageInUrl: boolean;
	/** Canonical HTML URL for this Markdown representation, emitted as an HTTP Link header. */
	canonicalUrl?: string;
}

/**
 * Shared caches key on the URL alone, so only a URL that names its language may
 * be cached there. Otherwise the first visitor's language is served to everyone.
 * Raw Markdown endpoints carry `X-Robots-Tag: noindex` so search engines do not
 * index them as titleless web pages while LLM/AI agents remain free to fetch them.
 */
export function createMarkdownResponse(body: string, { languageInUrl, canonicalUrl }: MarkdownResponseOptions): Response {
	const headers: Record<string, string> = languageInUrl
		? {
				"Content-Type": MARKDOWN_CONTENT_TYPE,
				"Cache-Control": EDGE_CACHE_CONTROL,
				"X-Robots-Tag": "noindex",
			}
		: {
				"Content-Type": MARKDOWN_CONTENT_TYPE,
				"Cache-Control": NEGOTIATED_CACHE_CONTROL,
				Vary: "Accept-Language, Cookie",
				"X-Robots-Tag": "noindex",
			};
	if (canonicalUrl) {
		headers.Link = `<${canonicalUrl}>; rel="canonical"`;
	}
	return new Response(body, { headers });
}
