import { getLLMText } from "@/lib/get-llm-text";
import { getRequestLanguage, isDocsLanguage, type DocsLanguage } from "@/lib/i18n";
import { getLocalizedSite, site } from "@/lib/site";
import { source } from "@/lib/source";

export const revalidate = false;

const EDGE_CACHE_CONTROL = "public, s-maxage=600, stale-while-revalidate=3600";

export async function GET(request: Request): Promise<Response> {
	const requested = new URL(request.url).searchParams.get("lang");
	const language: DocsLanguage = requested && isDocsLanguage(requested) ? requested : getRequestLanguage(request);
	const localized = getLocalizedSite(language);
	const pages = await Promise.all(source.getPages(language).map(getLLMText));
	const header = `# ${localized.title}\n\n${site.entityDefinition}`;
	return new Response([header, ...pages].join("\n\n---\n\n"), {
		headers: {
			"Content-Type": "text/markdown; charset=utf-8",
			"Cache-Control": EDGE_CACHE_CONTROL,
		},
	});
}
