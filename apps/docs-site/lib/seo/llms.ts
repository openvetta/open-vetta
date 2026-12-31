import { getSiteOrigin, toAbsoluteUrl } from "../site";

/** llms.txt is fetched out of context, so root-relative links must carry their origin to stay resolvable. */
export function absolutizeMarkdownLinks(markdown: string, origin = getSiteOrigin()): string {
	return markdown.replace(/\]\((\/(?!\/)[^)\s]*)\)/gu, (_match, path: string) => `](${toAbsoluteUrl(path, origin)})`);
}
