import { type JSX, type ReactNode, useCallback, useMemo } from "react";
import { type PrimitiveAtom, atom, useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import type { PluginHeaderActionContext, PluginHeaderActionSurface } from "@vetta-org/plugin-sdk";
import { type HeaderActionBarItem, HeaderActionBarView, type HeaderActionZone } from "@vetta-org/theme-ui/chat";
import { PluginActionProbeHost, type PublishedPluginActions } from "@domains/plugins/actions/PluginActionProbes";
import { type RegisteredHeaderAction, pluginHeaderActionsAtom } from "@shared/store/plugin-atoms";
import { DEFAULT_TOP_ACTIONS_BY_SURFACE, MAX_TOP_ACTIONS, moveHeaderAction, resolveHeaderLayout } from "./layout";
import { headerActionLayoutAtomFor } from "./layout-store";

export interface ConversationHeaderActionsProps {
	/** 宿主内置的动作，已按默认顺序排好；key 形如 `builtin:export`。 */
	readonly builtins: readonly HeaderActionBarItem[];
	/** 固定在最右、不参与排序与收纳的一格（活动面板开关）。 */
	readonly pinned: ReactNode;
}

export interface ConversationHeaderActionsProps {
	/** 宿主内置的动作，已按默认顺序排好；key 形如 `builtin:export`。 */
	readonly builtins: readonly HeaderActionBarItem[];
	/** 固定在最右、不参与排序与收纳的一格（活动面板开关）。 */
	readonly pinned: ReactNode;
	/** 当前页面；决定哪些插件动作出现，也决定布局存在哪一份。默认会话页。 */
	readonly surface?: PluginHeaderActionSurface;
	/** 交给插件 `useAction` 的当前工作目录。 */
	readonly cwd?: string | null;
}

/**
 * 会话页与新会话页顶栏右侧的统一按钮组：内置动作与插件动作合进同一个列表，按用户存下来的布局
 * 排出顶栏与收纳两部分（规则见 `layout.ts`）。
 */
export function ConversationHeaderActions({
	builtins,
	pinned,
	surface = "conversation",
	cwd = null,
}: ConversationHeaderActionsProps): JSX.Element {
	const registered = useAtomValue(pluginHeaderActionsAtom);
	// 每次挂载一份：页面卸载后插件探针的发布不会残留到下一次。
	const itemsAtom = useMemo(() => atom<PublishedPluginActions>({}), []);
	// 没声明 `surfaces` 的动作视为只在会话页出现（2.11.0 之前的行为）。
	const visible = useMemo(
		() => registered.filter((action) => (action.surfaces ?? (["conversation"] as const)).includes(surface)),
		[registered, surface],
	);
	const context = useMemo<PluginHeaderActionContext>(() => ({ surface, cwd: cwd ?? null }), [surface, cwd]);
	return (
		<>
			<PluginActionProbeHost registered={visible} context={context} itemsAtom={itemsAtom} />
			<HeaderActionBar
				registered={visible}
				itemsAtom={itemsAtom}
				builtins={builtins}
				pinned={pinned}
				surface={surface}
				cwd={cwd}
			/>
		</>
	);
}

function HeaderActionBar({
	registered,
	itemsAtom,
	builtins,
	pinned,
	surface = "conversation",
}: ConversationHeaderActionsProps & {
	readonly registered: readonly RegisteredHeaderAction[];
	readonly itemsAtom: PrimitiveAtom<PublishedPluginActions>;
}): JSX.Element {
	const { t } = useTranslation("chat");
	const pluginItems = useAtomValue(itemsAtom);
	const [saved, setSaved] = useAtom(headerActionLayoutAtomFor(surface));

	const { items, defaultOrder, preferredTop } = useMemo(() => {
		const byKey = new Map<string, HeaderActionBarItem>();
		const order: string[] = [];
		// 默认顺序：插件在前（离内置更远），内置在后；返回 null（此刻不适用）的插件动作不进布局、不占名额。
		for (const action of registered) {
			const item = pluginItems[action.actionId];
			if (!item) continue;
			byKey.set(item.key, item);
			order.push(item.key);
		}
		// 声明 `pin: "prefer"` 的动作（“状态就该看得见”那一类）请求在用户没调整过时上顶栏。
		const preferred = registered
			.filter((action) => action.pin === "prefer" && pluginItems[action.actionId])
			.map((action) => action.actionId);
		for (const item of builtins) {
			byKey.set(item.key, item);
			order.push(item.key);
		}
		return { items: byKey, defaultOrder: order, preferredTop: preferred };
	}, [builtins, pluginItems, registered]);

	const layout = useMemo(() => {
		// 默认顶栏 = 该页面的内置默认那几格 + 请求优先上栏的插件动作；7 格上限与用户调整由 resolveHeaderLayout 处理。
		const defaultTop = [...(DEFAULT_TOP_ACTIONS_BY_SURFACE[surface] ?? []), ...preferredTop];
		return resolveHeaderLayout(defaultOrder, saved, MAX_TOP_ACTIONS, defaultTop);
	}, [defaultOrder, preferredTop, saved, surface]);

	const onMove = useCallback(
		(key: string, zone: HeaderActionZone, index: number) => {
			const next = moveHeaderAction(layout, key, zone, index, saved);
			if (next) setSaved(next);
		},
		[layout, saved, setSaved],
	);

	const pick = (keys: readonly string[]): HeaderActionBarItem[] =>
		keys.flatMap((key) => {
			const item = items.get(key);
			return item ? [item] : [];
		});
	const top = pick(layout.top);
	const tray = pick(layout.tray);

	const labels = {
		customize: t("chatView.headerActions.customize"),
		topFull: t("chatView.headerActions.topFull"),
		moveToTop: t("chatView.headerActions.moveToTop"),
		moveToTray: t("chatView.headerActions.moveToTray"),
		adjust: t("chatView.headerActions.adjust"),
		done: t("chatView.headerActions.done"),
		more: t("chatView.headerActions.more"),
	};

	return (
		<HeaderActionBarView top={top} tray={tray} pinned={pinned} maxTop={MAX_TOP_ACTIONS} labels={labels} onMove={onMove} />
	);
}
