import type { StructuredData } from "fumadocs-core/mdx-plugins";
import { docsI18n } from "./i18n";

interface SearchablePage {
	url: string;
	locale?: string;
	data: { title: string; description?: string; structuredData: StructuredData };
}

/** Translations share one public URL, so the document ID also needs the language. */
export function buildSearchIndex(page: SearchablePage) {
	return {
		title: page.data.title,
		description: page.data.description,
		url: page.url,
		id: `${page.locale ?? docsI18n.defaultLanguage}:${page.url}`,
		structuredData: page.data.structuredData,
	};
}
