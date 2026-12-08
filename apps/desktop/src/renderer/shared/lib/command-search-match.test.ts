import { describe, expect, it } from "vitest";
import { matchCommandSearchEntry } from "./command-search-match";

describe("matchCommandSearchEntry · keywords", () => {
	it("matches hidden keyword aliases without creating title or subtitle highlights", () => {
		const match = matchCommandSearchEntry(
			{
				title: "网络代理",
				subtitle: "环境与网络",
				keywords: ["proxy", "socks5", "http"],
			},
			["proxy"],
		);

		expect(match).not.toBeNull();
		expect(match?.titleHighlights).toEqual([]);
		expect(match?.subtitleHighlights).toEqual([]);
		expect(match?.score).toBeGreaterThan(0);
	});

	it("ranks title and subtitle hits above keyword-only hits", () => {
		const titleHit = matchCommandSearchEntry({ title: "Proxy", subtitle: "Network" }, ["proxy"]);
		const subtitleHit = matchCommandSearchEntry({ title: "Settings", subtitle: "Proxy" }, ["proxy"]);
		const keywordHit = matchCommandSearchEntry({ title: "网络设置", subtitle: "环境与网络", keywords: ["proxy"] }, [
			"proxy",
		]);

		expect(titleHit?.score).toBeGreaterThan(subtitleHit?.score ?? 0);
		expect(subtitleHit?.score).toBeGreaterThan(keywordHit?.score ?? 0);
	});

	it("supports mixing title, subtitle, and keyword tokens in one multi-token query", () => {
		const match = matchCommandSearchEntry(
			{
				title: "执行安全",
				subtitle: "安全与权限",
				keywords: ["sandbox", "沙盒"],
			},
			["安全", "sandbox"],
		);

		expect(match).not.toBeNull();
		expect(match?.titleHighlights).toEqual([{ start: 2, end: 4 }]);
	});
});
