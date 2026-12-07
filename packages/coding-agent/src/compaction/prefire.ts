/**
 * 后台压缩的时机与前缀指纹。
 *
 * 到达压缩阈值前 lead 个百分点时，后台先为当前历史前缀生成摘要；到阈值时若前缀未变就直接采用，
 * 用户无感。采用时沿用生成时的切点，保留的尾巴比按当下重新切略大。只有上下文涨到硬上限
 * （阈值与窗口的中点）或模型报告溢出时，模型调用才会停下来等摘要。
 *
 * 指纹 = 上一次 compaction 边界之后、firstKeptEntryId 之前全部 entry id 链的
 * FNV-1a 哈希。rewind / 分支切换 / 编辑历史都会改变 id 链 → 指纹天然失效，
 * 无需额外事件监听。摘要仅存内存（会话重载后重新生成）。
 */

import type { CompactionHistoryEntry, CompactionSettings } from "./contracts.js";
import { getCompactThreshold } from "./token-policy.js";

/** 阈值前多少个百分点（相对 context window）开始 prefire。 */
export const PREFIRE_LEAD_PERCENT = 10;

/** FNV-1a 32-bit（与依赖无关的稳定哈希，输出 8 位 hex）。 */
function fnv1a(text: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		hash ^= text.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 计算「将被摘要的前缀」的指纹。
 * @returns firstKeptEntryId 不在当前分支（或落在上一次 compaction 之前）时返回 undefined。
 */
export function fingerprintCompactionPrefix(
	pathEntries: readonly CompactionHistoryEntry[],
	firstKeptEntryId: string,
): string | undefined {
	let boundaryStart = 0;
	for (let i = pathEntries.length - 1; i >= 0; i--) {
		if (pathEntries[i].type === "compaction") {
			boundaryStart = i + 1;
			break;
		}
	}
	const keptIndex = pathEntries.findIndex((entry) => entry.id === firstKeptEntryId);
	if (keptIndex < boundaryStart) return undefined; // 含 -1（id 不在分支上）
	const ids: string[] = [];
	for (let i = boundaryStart; i < keptIndex; i++) {
		ids.push(pathEntries[i].id ?? "");
	}
	return fnv1a(`${ids.join("\n")}|${firstKeptEntryId}`);
}

/** How close the context is to needing a compaction, from the cheapest response to the most urgent. */
export type CompactionPressure = "below" | "prefire" | "threshold" | "hard-limit";

/**
 * 「prefire」开始在后台生成摘要；「threshold」摘要一好就采用，不等；「hard-limit」等摘要，
 * 每个摘要只等一次。硬上限取阈值与窗口的中点，留一半预留空间给接下来的回答。
 */
export function getCompactionPressure(
	contextTokens: number,
	contextWindow: number,
	settings: CompactionSettings,
): CompactionPressure {
	if (contextWindow <= 0) return "below";
	const threshold = getCompactThreshold(contextWindow, settings);
	if (contextTokens > getCompactHardLimit(contextWindow, settings)) return "hard-limit";
	if (contextTokens > threshold) return "threshold";
	const lead = Math.floor((contextWindow * PREFIRE_LEAD_PERCENT) / 100);
	return contextTokens >= threshold - lead ? "prefire" : "below";
}

/** Context size at which a model call stops and waits for the background summary. */
export function getCompactHardLimit(contextWindow: number, settings: CompactionSettings): number {
	const threshold = getCompactThreshold(contextWindow, settings);
	return threshold + Math.floor(Math.max(0, contextWindow - threshold) / 2);
}
