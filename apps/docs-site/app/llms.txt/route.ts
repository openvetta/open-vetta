import { getDocsMessages, getRequestLanguage, isDocsLanguage, type DocsLanguage } from "@/lib/i18n";
import { createMarkdownResponse } from "@/lib/markdown-response";
import { absolutizeMarkdownLinks } from "@/lib/seo/llms";
import { getLocalizedSite, site } from "@/lib/site";
import { source } from "@/lib/source";
import { llms } from "fumadocs-core/source";

export const revalidate = false;

function insertEntityDefinition(index: string, heading: string): string {
	const trimmed = index.trimStart();
	const firstLineBreak = trimmed.indexOf("\n");
	if (trimmed.startsWith("# ") && firstLineBreak !== -1) {
		const titleLine = trimmed.slice(0, firstLineBreak);
		const body = trimmed.slice(firstLineBreak + 1).trimStart();
		return `${titleLine}\n\n${site.entityDefinition}\n\n${body}`;
	}
	return `# ${heading}\n\n${site.entityDefinition}\n\n${trimmed}`;
}

export function GET(request: Request): Response {
	const requested = new URL(request.url).searchParams.get("lang");
	const languageInUrl = requested !== null && isDocsLanguage(requested);
	const language: DocsLanguage = languageInUrl ? requested : getRequestLanguage(request);
	const text = getDocsMessages(language);
	const localized = getLocalizedSite(language);
	const index = absolutizeMarkdownLinks(insertEntityDefinition(llms(source).index(language), localized.title));
	const extras = [
		"",
		`## ${text.optional}`,
		"",
		`- [${text.website}](${site.marketingUrl}): ${text.websiteDescription}`,
		`- [${text.downloadApp}](${site.downloadUrl}): ${text.downloadDescription}`,
		`- [GitHub](${site.githubUrl}): ${text.githubDescription}`,
		`- ${text.markdownDescription}`,
		"",
	].join("\n");

	return createMarkdownResponse(`${index}${extras}`, { languageInUrl });
}
