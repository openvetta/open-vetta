import { getLLMText } from "@/lib/get-llm-text";
import { getRequestLanguage, isDocsLanguage, type DocsLanguage } from "@/lib/i18n";
import { createMarkdownResponse } from "@/lib/markdown-response";
import { getLocalizedSite, site } from "@/lib/site";
import { source } from "@/lib/source";

export const revalidate = false;

export async function GET(request: Request): Promise<Response> {
	const requested = new URL(request.url).searchParams.get("lang");
	const languageInUrl = requested !== null && isDocsLanguage(requested);
	const language: DocsLanguage = languageInUrl ? requested : getRequestLanguage(request);
	const localized = getLocalizedSite(language);
	const pages = await Promise.all(source.getPages(language).map(getLLMText));
	const header = `# ${localized.title}\n\n${site.entityDefinition}`;
	return createMarkdownResponse([header, ...pages].join("\n\n---\n\n"), { languageInUrl });
}
