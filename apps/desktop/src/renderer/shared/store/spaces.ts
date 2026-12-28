import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import type { StoredSpaceIcon } from "@/shared/spaces-ipc";

export const MAIN_SPACE = "main";
/** 工作空间名称的字数上限：再长在侧边栏胶囊和菜单里都显示不全。只限制输入，已有的长名称照常显示。 */
export const SPACE_NAME_MAX_LENGTH = 20;
/**
 * 界面上已经没有工作空间图标。字段仍要写：手机端和旧版桌面端会丢掉没有图标的空间；已有的值原样保留。
 */
export const DEFAULT_SPACE_ICON: StoredSpaceIcon = { kind: "solar", value: "folder" };

export interface Space {
	id: string;
	name: string;
	icon: StoredSpaceIcon;
	/**
	 * 空间内的会话能否看见同空间的兄弟项目（ADR-0159）。缺省视为开启，旧配置无需迁移；
	 * 只有明确关闭时才写 `false`。
	 */
	siblingProjects?: boolean;
}

/** 空间是否开启「会话能看见同空间的项目」。主空间不支持。 */
export function spaceShowsSiblingProjects(space: Pick<Space, "siblingProjects">): boolean {
	return space.siblingProjects !== false;
}

export type SpaceItem = { kind: "project" | "conversation"; key: string };
export type SpaceLocation =
	| { kind: "project"; cwd: string }
	| { kind: "conversation"; cwd: string; path: string; viewer?: boolean };

export interface SpaceState {
	spaces: Space[];
	selected: string;
	projects: Record<string, string>;
	conversations: Record<string, string>;
	locations: Record<string, SpaceLocation>;
}

export const INITIAL_SPACES: SpaceState = {
	spaces: [],
	selected: MAIN_SPACE,
	projects: {},
	conversations: {},
	locations: {},
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readIcon(icon: unknown): StoredSpaceIcon {
	return isRecord(icon) && typeof icon.kind === "string" && typeof icon.value === "string"
		? { kind: icon.kind, value: icon.value }
		: DEFAULT_SPACE_ICON;
}

export function spaceExists(state: SpaceState, id: string): boolean {
	return id === MAIN_SPACE || state.spaces.some((space) => space.id === id);
}

function isLocation(value: unknown): value is SpaceLocation {
	if (!isRecord(value)) return false;
	switch (value.kind) {
		case "project":
			return typeof value.cwd === "string";
		case "conversation":
			return (
				typeof value.cwd === "string" &&
				typeof value.path === "string" &&
				(value.viewer === undefined || typeof value.viewer === "boolean")
			);
		default:
			return false;
	}
}

export function readSpaces(value: unknown): SpaceState {
	if (!isRecord(value)) return INITIAL_SPACES;
	const ids = new Set([MAIN_SPACE]);
	const spaces: Space[] = [];
	for (const item of Array.isArray(value.spaces) ? value.spaces : []) {
		if (
			!isRecord(item) ||
			typeof item.id !== "string" ||
			!item.id ||
			ids.has(item.id) ||
			typeof item.name !== "string" ||
			!item.name.trim()
		)
			continue;
		ids.add(item.id);
		spaces.push({
			id: item.id,
			name: item.name,
			icon: readIcon(item.icon),
			...(item.siblingProjects === false ? { siblingProjects: false } : {}),
		});
	}
	const memberships = (entries: unknown) =>
		Object.fromEntries(
			Object.entries(isRecord(entries) ? entries : {}).filter(
				(entry): entry is [string, string] =>
					typeof entry[1] === "string" && ids.has(entry[1]) && entry[1] !== MAIN_SPACE,
			),
		);
	return {
		spaces,
		selected: typeof value.selected === "string" && ids.has(value.selected) ? value.selected : MAIN_SPACE,
		projects: memberships(value.projects),
		conversations: memberships(value.conversations),
		locations: Object.fromEntries(
			Object.entries(isRecord(value.locations) ? value.locations : {}).filter(
				(entry): entry is [string, SpaceLocation] => ids.has(entry[0]) && isLocation(entry[1]),
			),
		),
	};
}

const storage = createJSONStorage<unknown>();
export const spacesAtom = atomWithStorage<SpaceState>(
	"vetta.desktop-spaces.v1",
	INITIAL_SPACES,
	{
		getItem: (key, initial) => readSpaces(storage.getItem(key, initial)),
		setItem: (key, value) => storage.setItem(key, value),
		removeItem: (key) => storage.removeItem(key),
		subscribe: (key, callback, initial) =>
			storage.subscribe?.(key, (value) => callback(readSpaces(value)), initial) ?? (() => {}),
	},
	{ getOnInit: true },
);
export const selectedSpaceAtom = atom((get) => get(spacesAtom).selected);

export function spaceOf(state: SpaceState, { kind, key }: SpaceItem): string {
	const membership = kind === "project" ? state.projects : state.conversations;
	return Object.hasOwn(membership, key) ? membership[key] : MAIN_SPACE;
}

export function selectSpace(state: SpaceState, id: string): SpaceState {
	return spaceExists(state, id) && state.selected !== id ? { ...state, selected: id } : state;
}

export function assignSpace(state: SpaceState, item: SpaceItem, id: string): SpaceState {
	if (!spaceExists(state, id)) id = MAIN_SPACE;
	if (spaceOf(state, item) === id) return state;
	const field = item.kind === "project" ? "projects" : "conversations";
	const membership = { ...state[field] };
	if (id === MAIN_SPACE) delete membership[item.key];
	else
		Object.defineProperty(membership, item.key, { value: id, enumerable: true, configurable: true, writable: true });
	return { ...state, [field]: membership };
}

export function reorderSpace(state: SpaceState, source: string, target: string): SpaceState {
	const from = state.spaces.findIndex(({ id }) => id === source);
	const to = state.spaces.findIndex(({ id }) => id === target);
	if (from === -1 || to === -1 || from === to) return state;
	const spaces = [...state.spaces];
	spaces.splice(to, 0, ...spaces.splice(from, 1));
	return { ...state, spaces };
}

/** 把 `id` 移到 `beforeId` 之前，null 表示移到末尾；主工作空间固定在最前，不参与排序。 */
export function moveSpaceBefore(state: SpaceState, id: string, beforeId: string | null): SpaceState {
	const moved = state.spaces.find((space) => space.id === id);
	if (!moved || id === beforeId) return state;
	const rest = state.spaces.filter((space) => space !== moved);
	const at = beforeId === null ? rest.length : rest.findIndex((space) => space.id === beforeId);
	if (at === -1 || state.spaces[at] === moved) return state;
	return { ...state, spaces: [...rest.slice(0, at), moved, ...rest.slice(at)] };
}

/** 会话被删除后清掉空间里指向它的位置与归属，避免下次启动拿着已不存在的会话路径恢复。 */
export function forgetRemovedConversationPaths(state: SpaceState, sessionPaths: ReadonlySet<string>): SpaceState {
	if (sessionPaths.size === 0) return state;
	let changed = false;
	const locations: Record<string, SpaceLocation> = {};
	for (const [spaceId, location] of Object.entries(state.locations)) {
		if (location.kind === "conversation" && sessionPaths.has(location.path)) {
			changed = true;
			continue;
		}
		locations[spaceId] = location;
	}
	let conversations = state.conversations;
	for (const path of sessionPaths) {
		if (!Object.hasOwn(conversations, path)) continue;
		if (conversations === state.conversations) conversations = { ...state.conversations };
		delete conversations[path];
		changed = true;
	}
	return changed ? { ...state, locations, conversations } : state;
}

/** 忘掉当前空间的上次位置；选中的空间、归属和其他空间的位置不变。 */
export function forgetSelectedSpaceLocation(state: SpaceState): SpaceState {
	if (!Object.hasOwn(state.locations, state.selected)) return state;
	const locations = { ...state.locations };
	delete locations[state.selected];
	return { ...state, locations };
}

export function forgetSpace(state: SpaceState, id: string): SpaceState {
	if (id === MAIN_SPACE || !spaceExists(state, id)) return state;
	const locations = { ...state.locations };
	if (state.selected === id && locations[id]) locations[MAIN_SPACE] = locations[id];
	delete locations[id];
	return {
		spaces: state.spaces.filter((space) => space.id !== id),
		selected: state.selected === id ? MAIN_SPACE : state.selected,
		projects: Object.fromEntries(Object.entries(state.projects).filter(([, owner]) => owner !== id)),
		conversations: Object.fromEntries(Object.entries(state.conversations).filter(([, owner]) => owner !== id)),
		locations,
	};
}

export const spaceEditorAtom = atom<{ space?: Space; move?: SpaceItem } | null>(null);
