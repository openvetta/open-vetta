import { raw } from "hast-util-raw";
import type { Schema } from "hast-util-sanitize";
import { defaultSchema, sanitize } from "hast-util-sanitize";

/** Prefix put on every id in a document, so its markup cannot shadow ids of the host page. */
export const DOCUMENT_ID_PREFIX = "user-content-";

type HastTree = Parameters<typeof sanitize>[0];
interface HastNode {
	type: string;
	tagName?: string;
	properties?: Record<string, unknown>;
	children?: HastNode[];
}

/**
 * GitHub's allowlist, plus what our own remark plugins emit. URL schemes are not checked
 * here: react-markdown runs `chatUrlTransform` on the resulting tree, which also knows
 * about local paths.
 */
const DOCUMENT_SCHEMA: Schema = {
	...defaultSchema,
	attributes: {
		...defaultSchema.attributes,
		code: [["className", /^language-./, "math-inline", "math-display"]],
		"vetta-svg": ["source"],
	},
	clobberPrefix: DOCUMENT_ID_PREFIX,
	protocols: { cite: ["http", "https"], longDesc: ["http", "https"] },
	// Their text is code or fallback content, never something to read.
	strip: ["script", "style", "template", "title", "iframe", "object", "noscript"],
	tagNames: [...(defaultSchema.tagNames ?? []), "center", "vetta-svg"],
};

/** Cheap test that lets documents without markup skip the HTML parser entirely. */
export function mayContainHtml(markdown: string): boolean {
	return /<[a-z!/?]/i.test(markdown);
}

/** Elements a Markdown extension produced itself keep the properties it gave them. */
function schemaForExtensions(tree: HastNode, tagNames: readonly string[]): Schema {
	if (tagNames.length === 0) return DOCUMENT_SCHEMA;
	const properties = new Map(tagNames.map((name) => [name, new Set<string>()]));
	const pending = [tree];
	for (let node = pending.pop(); node; node = pending.pop()) {
		const known = node.tagName ? properties.get(node.tagName) : undefined;
		if (known) for (const name of Object.keys(node.properties ?? {})) known.add(name);
		if (node.children) for (const child of node.children) pending.push(child);
	}
	const attributes = { ...DOCUMENT_SCHEMA.attributes };
	for (const [name, names] of properties) attributes[name] = [...(attributes[name] ?? []), ...names];
	return { ...DOCUMENT_SCHEMA, attributes, tagNames: [...(DOCUMENT_SCHEMA.tagNames ?? []), ...tagNames] };
}

/** Parses the HTML inside a Markdown document and keeps only the safe subset. */
export function rehypeDocumentHtml({ extensionTags = [] }: { extensionTags?: readonly string[] } = {}) {
	return (tree: HastTree): HastTree => {
		const schema = schemaForExtensions(tree as HastNode, extensionTags);
		return sanitize(raw(tree), schema);
	};
}

/** GitHub's heading anchor: lower case, punctuation removed, spaces as hyphens. */
export function headingSlug(text: string): string {
	return text
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
		.replace(/ /g, "-");
}

/** Finds what `#fragment` points at: an explicit id or name first, then a heading. */
export function findDocumentAnchor(container: ParentNode, fragment: string): Element | null {
	let target = fragment.replace(/^#/, "");
	try {
		target = decodeURIComponent(target);
	} catch {
		// A stray "%" is part of the name.
	}
	if (!target) return null;
	const names = new Set([target, `${DOCUMENT_ID_PREFIX}${target}`]);
	for (const element of container.querySelectorAll("[id], a[name]")) {
		if (names.has(element.id) || names.has(element.getAttribute("name") ?? "")) return element;
	}
	const seen = new Map<string, number>();
	for (const heading of container.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
		const slug = headingSlug(heading.textContent ?? "");
		const count = seen.get(slug) ?? 0;
		seen.set(slug, count + 1);
		if ((count === 0 ? slug : `${slug}-${count}`) === target.toLowerCase()) return heading;
	}
	return null;
}

/** The file a document link points at, without its query or fragment; null for any other link. */
export function documentLinkPath(href: string): string | null {
	const path = href.replace(/[?#].*$/, "");
	if (!path || path.startsWith("//")) return null;
	if (/^[a-z][a-z\d+.-]+:/i.test(path)) return null;
	try {
		return decodeURIComponent(path);
	} catch {
		return path;
	}
}
