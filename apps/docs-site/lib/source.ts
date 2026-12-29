import { loader } from "fumadocs-core/source";
import { pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";
import { docsI18n } from "./i18n";

const docs = defineDocs({
	dir: "content/docs",
	docs: {
		schema: pageSchema.extend({ seoDescription: pageSchema.shape.description }),
		postprocess: {
			includeProcessedMarkdown: true,
		},
	},
});

export const source = loader({
	baseUrl: "/",
	i18n: docsI18n,
	source: docs.toFumadocsSource(),
});
