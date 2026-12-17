import type { ChatConversationItem } from "@shared/store/atoms";
import type { HistoryEntry } from "@vetta/runtime-core";
import type { HistoryPatch } from "@vetta/runtime-core/conversation";
import { createHistoryChatFold, type HistoryChatFold } from "./chat-service";

/**
 * 把只读查看器推来的历史变化（{@link HistoryPatch}）累积成对话视图。
 *
 * 追加的条目只折叠新增部分；尾部被改写（切换分支等）时从头重折，这种情况很少。
 * 返回的条目是快照：没变的条目与回复里没变的块沿用上一次的对象，React 据此跳过它们；
 * 变了的条目换成新对象。之后的变化不会改动已经返回的对象。
 */
export interface HistoryChatProjector {
	apply(patch: HistoryPatch): ChatConversationItem[];
}

export function createHistoryChatProjector(): HistoryChatProjector {
	let history: HistoryEntry[] = [];
	let fold: HistoryChatFold = createHistoryChatFold();
	let shown: ChatConversationItem[] = [];
	return {
		apply(patch) {
			if (patch.start > history.length) {
				throw new Error(`History patch starts at ${patch.start} but only ${history.length} entries are known`);
			}
			if (patch.start < history.length) {
				history = history.slice(0, patch.start);
				fold = createHistoryChatFold();
				for (const entry of history) fold.push(entry);
			}
			for (const entry of patch.entries) {
				history.push(entry);
				fold.push(entry);
			}
			shown = reuseUnchanged(shown, fold.view());
			return shown;
		},
	};
}

function reuseUnchanged(
	previous: readonly ChatConversationItem[],
	next: readonly ChatConversationItem[],
): ChatConversationItem[] {
	return next.map((item, index) => snapshotItem(previous[index], item));
}

/** 折叠只会原地改写回复（块与文字），其余条目要变都会换成新对象，所以只有回复需要拷贝和逐项比较。 */
function snapshotItem(previous: ChatConversationItem | undefined, item: ChatConversationItem): ChatConversationItem {
	if (item.kind !== "agent") return item;
	if (previous?.kind !== "agent") return { ...item, blocks: item.blocks.map((block) => ({ ...block })) };
	const blocks = item.blocks.map((block, index) => {
		const before = previous.blocks[index];
		return before && shallowEqual(before, block) ? before : { ...block };
	});
	const unchanged =
		blocks.length === previous.blocks.length &&
		blocks.every((block, index) => block === previous.blocks[index]) &&
		shallowEqual({ ...previous, blocks: undefined }, { ...item, blocks: undefined });
	return unchanged ? previous : { ...item, blocks };
}

function shallowEqual(left: object, right: object): boolean {
	const leftEntries = Object.entries(left);
	if (leftEntries.length !== Object.keys(right).length) return false;
	return leftEntries.every(([key, value]) => (right as Record<string, unknown>)[key] === value);
}
