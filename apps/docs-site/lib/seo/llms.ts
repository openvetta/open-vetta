import { getSiteOrigin, toAbsoluteUrl } from "../site";

/** llms.txt is fetched out of context, so root-relative links must carry their origin to stay resolvable. */
export function absolutizeMarkdownLinks(markdown: string, origin = getSiteOrigin()): string {
	return markdown.replace(/\]\((\/(?!\/)[^)\s]*)\)/gu, (_match, link: string) => {
		// The canonical form adds a trailing slash, which must not end up inside a query or fragment.
		const suffixStart = link.search(/[?#]/u);
		const path = suffixStart === -1 ? link : link.slice(0, suffixStart);
		return `](${toAbsoluteUrl(path, origin)}${link.slice(path.length)})`;
	});
}
