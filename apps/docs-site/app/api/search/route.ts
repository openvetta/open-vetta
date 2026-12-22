import { buildSearchIndex } from "@/lib/search-index";
import { source } from "@/lib/source";
import { createFromSource } from "fumadocs-core/search/server";

export const { GET } = createFromSource(source, { buildIndex: buildSearchIndex });
