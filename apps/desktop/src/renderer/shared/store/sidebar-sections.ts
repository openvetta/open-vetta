import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

/** 侧栏会话区的四个分段，用户可以各自显示 / 隐藏并调整先后。 */
export const SIDEBAR_SECTION_IDS = ["projects", "conversations", "claw", "archived"] as const;
export type SidebarSectionId = (typeof SIDEBAR_SECTION_IDS)[number];

export interface SidebarSectionLayout {
	/** 恒为四个分段的一个排列，隐藏的分段也保留位置，再次显示时回到原处。 */
	readonly order: readonly SidebarSectionId[];
	readonly hidden: readonly SidebarSectionId[];
}

const STORAGE_KEY = "vetta-sidebar-section-layout";
const SCHEMA_VERSION = 1;
/** Claw 只有接了 IM 渠道的人才用得上，默认不显示。 */
export const DEFAULT_SIDEBAR_SECTION_LAYOUT: SidebarSectionLayout = { order: SIDEBAR_SECTION_IDS, hidden: ["claw"] };

function sectionIds(value: unknown): SidebarSectionId[] | null {
	if (!Array.isArray(value)) return null;
	return SIDEBAR_SECTION_IDS.filter((id) => value.includes(id)).sort((a, b) => value.indexOf(a) - value.indexOf(b));
}

/** 逐字段回落；顺序里缺的分段补在末尾，保证每个分段都能被找到。 */
export function parseSidebarSectionLayout(value: unknown): SidebarSectionLayout {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_SIDEBAR_SECTION_LAYOUT;
	const input = value as { schemaVersion?: unknown; order?: unknown; hidden?: unknown };
	if (input.schemaVersion !== SCHEMA_VERSION) return DEFAULT_SIDEBAR_SECTION_LAYOUT;
	const order = sectionIds(input.order) ?? [];
	return {
		order: [...order, ...SIDEBAR_SECTION_IDS.filter((id) => !order.includes(id))],
		hidden: sectionIds(input.hidden) ?? DEFAULT_SIDEBAR_SECTION_LAYOUT.hidden,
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

function loadLayout(): SidebarSectionLayout {
	try {
		const raw = localStorage.getItem(STORAGE_KEY);
		return raw ? parseSidebarSectionLayout(JSON.parse(raw) as unknown) : DEFAULT_SIDEBAR_SECTION_LAYOUT;
	} catch {
		return DEFAULT_SIDEBAR_SECTION_LAYOUT;
	}
}

const layoutStateAtom = atom<SidebarSectionLayout>(loadLayout());
export const sidebarSectionLayoutAtom = atom(
	(get) => get(layoutStateAtom),
	(_get, set, next: SidebarSectionLayout) => {
		try {
			localStorage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...next }));
		} catch {
			// 隐私模式或配额不足时保留当前内存态；分段布局只是本机 UI 偏好。
		}
		set(layoutStateAtom, next);
	},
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
