/** 已经关掉介绍卡片的赞助商 ID；换了赞助商会重新出现一次。 */
export const DISMISSED_SPONSORS_KEY = "vetta-dismissed-sponsors";

export function readDismissedSponsors(): readonly string[] {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(DISMISSED_SPONSORS_KEY) ?? "[]");
		return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
	} catch {
		return [];
	}
}

export function writeDismissedSponsors(ids: readonly string[]): void {
	try {
		localStorage.setItem(DISMISSED_SPONSORS_KEY, JSON.stringify(ids));
	} catch {
		// 忽略隐私模式或存储受限
	}
}
