import { llms } from "fumadocs-core/source";
import { absolutizeMarkdownLinks } from "./seo/llms";
import { toAbsoluteUrl } from "./site";
import { source } from "./source";

export async function getLLMText(page: (typeof source)["$inferPage"]): Promise<string> {
	if (page.url === "/") return absolutizeMarkdownLinks(llms(source).index(page.locale));

	const processed = await page.data.getText("processed");
	const description = page.data.description ? `\n> ${page.data.description}\n` : "";
	return `# ${page.data.title}\n${description}\nCanonical page: ${toAbsoluteUrl(page.url)}\n\n${absolutizeMarkdownLinks(processed)}`;
}
