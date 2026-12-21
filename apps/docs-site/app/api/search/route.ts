import { docsI18n } from "@/lib/i18n";
import { source } from "@/lib/source";
import { createFromSource } from "fumadocs-core/search/server";

export const { GET } = createFromSource(source, {
	buildIndex(page) {
		const locale = page.locale ?? docsI18n.defaultLanguage;
		return {
			title: page.data.title,
			description: page.data.description,
			url: page.url,
			id: `${locale}:${page.url}`,
			structuredData: page.data.structuredData,
		};
	},
});
