import { docsI18n } from "@/lib/i18n";
import { getContentLastModified } from "@/lib/seo/last-modified";
import { buildSitemapEntries } from "@/lib/seo/sitemap";
import { source } from "@/lib/source";
import type { MetadataRoute } from "next";

function latestDate(left?: string, right?: string): string | undefined {
	if (!left) return right;
	if (!right) return left;
	return Date.parse(right) > Date.parse(left) ? right : left;
}

export default function sitemap(): MetadataRoute.Sitemap {
	const lastModifiedByPath = new Map<string, string | undefined>();

	for (const language of docsI18n.languages) {
		for (const page of source.getPages(language)) {
			const modified = page.absolutePath ? getContentLastModified(page.absolutePath) : undefined;
			lastModifiedByPath.set(page.url, latestDate(lastModifiedByPath.get(page.url), modified));
		}
	}

	const pages = Array.from(lastModifiedByPath, ([path, lastModified]) => ({
		path,
		lastModified,
	}));

	return buildSitemapEntries(pages);
}
