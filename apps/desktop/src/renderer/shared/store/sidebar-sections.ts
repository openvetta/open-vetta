import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

/** 侧栏会话区的四个分段，用户可以各自显示 / 隐藏并调整先后。 */
export const SIDEBAR_SECTION_IDS = ["projects", "conversations", "claw", "archived"] as const;
export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

export interface SidebarSectionLayout {
	/** 恒为该布局全部分段的一个排列，隐藏的分段也保留位置，再次显示时回到原处。 */
	readonly order: readonly SidebarSectionId[];
	readonly hidden: readonly SidebarSectionId[];
}

const SCHEMA_VERSION = 1;
/** Claw 只有接了 IM 渠道的人才用得上，默认不显示。 */
export const DEFAULT_SIDEBAR_SECTION_LAYOUT: SidebarSectionLayout = { order: SIDEBAR_SECTION_IDS, hidden: ["claw"] };

/** 按状态分组时各项目和对话合成一个列表，可开关的只剩这两段，排在列表下面，默认都不显示。 */
export const DEFAULT_STATUS_SECTION_LAYOUT: SidebarSectionLayout = {
	order: ["claw", "archived"],
	hidden: ["claw", "archived"],
};

/** 逐字段回落到 `defaults`；顺序里缺的分段补在末尾，保证每个分段都能被找到。 */
export function parseSidebarSectionLayout(
	value: unknown,
	defaults: SidebarSectionLayout = DEFAULT_SIDEBAR_SECTION_LAYOUT,
): SidebarSectionLayout {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return defaults;
	const input = value as { schemaVersion?: unknown; order?: unknown; hidden?: unknown };
	if (input.schemaVersion !== SCHEMA_VERSION) return defaults;
	const sectionIds = (ids: unknown): SidebarSectionId[] | null =>
		Array.isArray(ids)
			? defaults.order.filter((id) => ids.includes(id)).sort((a, b) => ids.indexOf(a) - ids.indexOf(b))
			: null;
	const order = sectionIds(input.order) ?? [];
	return {
		order: [...order, ...defaults.order.filter((id) => !order.includes(id))],
		hidden: sectionIds(input.hidden) ?? defaults.hidden,
	};
}

export function setSectionVisible(
	layout: SidebarSectionLayout,
	id: SidebarSectionId,
	visible: boolean,
): SidebarSectionLayout {
	const hidden = layout.hidden.filter((candidate) => candidate !== id);
	return { ...layout, hidden: visible ? hidden : [...hidden, id] };
}

/** 把分段移到 `beforeId` 之前；null 表示移到末尾。 */
export function moveSection(
	layout: SidebarSectionLayout,
	id: SidebarSectionId,
	beforeId: SidebarSectionId | null,
): SidebarSectionLayout {
	if (id === beforeId) return layout;
	const order = layout.order.filter((candidate) => candidate !== id);
	order.splice(beforeId === null ? order.length : order.indexOf(beforeId), 0, id);
	return { ...layout, order };
}

function sectionLayoutAtom(storageKey: string, defaults: SidebarSectionLayout) {
	const load = (): SidebarSectionLayout => {
		try {
			const raw = localStorage.getItem(storageKey);
			return raw ? parseSidebarSectionLayout(JSON.parse(raw) as unknown, defaults) : defaults;
		} catch {
			return defaults;
		}
	};
	const stateAtom = atom<SidebarSectionLayout>(load());
	return atom(
		(get) => get(stateAtom),
		(_get, set, next: SidebarSectionLayout) => {
			try {
				localStorage.setItem(storageKey, JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...next }));
			} catch {
				// 隐私模式或配额不足时保留当前内存态；分段布局只是本机 UI 偏好。
			}
			set(stateAtom, next);
		},
	);
}

/** 按项目分组时的分段布局。 */
export const sidebarSectionLayoutAtom = sectionLayoutAtom(
	"vetta-sidebar-section-layout",
	DEFAULT_SIDEBAR_SECTION_LAYOUT,
);
/** 按状态分组时，状态列表下面那几段的布局。 */
export const sidebarStatusSectionLayoutAtom = sectionLayoutAtom(
	"vetta-sidebar-status-section-layout",
	DEFAULT_STATUS_SECTION_LAYOUT,
);

const hiddenProjectsStorageAtom = atomWithStorage<unknown>("vetta-sidebar-hidden-projects", [], undefined, {
	getOnInit: true,
});
/** 在「过滤」里取消勾选的项目（cwd，批量项目为 id）。存隐藏项而不是显示项，新加的项目才会默认显示。 */
export const sidebarHiddenProjectsAtom = atom(
	(get): ReadonlySet<string> => {
		const stored = get(hiddenProjectsStorageAtom);
		return new Set(Array.isArray(stored) ? stored.filter((key): key is string => typeof key === "string") : []);
	},
	(_get, set, next: ReadonlySet<string>) => set(hiddenProjectsStorageAtom, [...next]),
);

/** 「Claw」分段是否展开。 */
export const sidebarClawOpenAtom = atomWithStorage<boolean>("vetta-sidebar-claw-open", true, undefined, {
	getOnInit: true,
});

/** 按项目分组时「对话」分段是否展开。 */
export const sidebarConversationsOpenAtom = atomWithStorage<boolean>(
	"vetta-sidebar-conversations-open",
	true,
	undefined,
	{ getOnInit: true },
);
