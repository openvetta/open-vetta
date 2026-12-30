import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { activeSessionPathAtom } from "./chat-atoms";
import { pendingInteractionPathsAtom } from "./pending-interactions-atoms";
import { pluginActivityTabsAtom } from "./plugin-atoms";
import { standaloneActivityActiveAtom } from "./standalone-activity-atoms";

/**
 * 独立模式下会话被别的标签盖住时，浮在标签内容上的对话：
 * `composer` 只有输入框，`expanded` 连同消息流，`minimized` 收成一个小按钮。
 */
export type ChatDockMode = "composer" | "expanded" | "minimized";

/** 按标签卡记住：挡住内容的程度因面板而异。 */
const chatDockModeByTabAtom = atomWithStorage<Readonly<Record<string, ChatDockMode>>>(
	"vetta-chat-dock-mode",
	{},
	undefined,
	{ getOnInit: true },
);

/** 前台标签卡要不要浮着对话：由面板注册时声明（`conversationDock`），没声明的不打扰。 */
const dockTabAtom = atom((get) => {
	const active = get(standaloneActivityActiveAtom);
	if (active === null) return null;
	const wanted = get(pluginActivityTabsAtom).some(
		(tab) => tab.conversationDock === true && `plugin:${tab.pluginId}:${tab.tabId}` === active,
	);
	return wanted ? active : null;
});

/** 会话有提问、审批在等用户。 */
const awaitingUserAtom = atom((get) => {
	const path = get(activeSessionPathAtom);
	return path !== null && (get(pendingInteractionPathsAtom).get(path) ?? 0) > 0;
});

/** 当前标签上对话的样子；会话自己在前台、或标签没要对话时为 null。写入只影响当前标签。 */
export const chatDockModeAtom = atom(
	(get): ChatDockMode | null => {
		const tab = get(dockTabAtom);
		if (tab === null) return null;
		const mode = get(chatDockModeByTabAtom)[tab] ?? "composer";
		// 提问和审批的面板长在输入框上，收起时也要露出来，否则 agent 会一直卡着没人知道。
		return mode === "minimized" && get(awaitingUserAtom) ? "composer" : mode;
	},
	(get, set, mode: ChatDockMode) => {
		const tab = get(dockTabAtom);
		if (tab !== null) set(chatDockModeByTabAtom, { ...get(chatDockModeByTabAtom), [tab]: mode });
	},
);
