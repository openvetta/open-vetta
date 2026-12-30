/**
 * 右上角「交互」按钮跟着画框有无走。
 *
 * 复现的 bug：vetd_create 建好空设计就自动打开画布，画框之后才写进来；按钮停在
 * 「没有画框」的置灰状态，得把活动面板关掉重开才能点。
 */
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

interface FakeSession {
	manifest: { frames: { id: string; x: number }[] };
	readonly listeners: Set<(change: string) => void>;
}

const mocks = vi.hoisted(() => ({
	sessions: [] as FakeSession[],
	canvasRenders: 0,
	/** 旧宿主没有这个方法，默认不给。 */
	setDockVisible: undefined as ((visible: boolean) => void) | undefined,
	startDesignServer: vi.fn(),
	// 必须是稳定引用：t 在开设计那个 effect 的依赖里，每次渲染换新函数会无限重开。
	t: (key: string) => key,
	notesVisibility: { visible: true, show: () => undefined, toggle: () => undefined },
}));

vi.mock("@vetta-org/plugin-sdk", () => ({
	useActivityTab: () => ({ cwd: "C:/project", active: true, setConversationDockVisible: mocks.setDockVisible }),
	useTranslation: () => ({ t: mocks.t }),
}));

vi.mock("../src/engine/engine-manager", () => ({
	startDesignServer: mocks.startDesignServer,
	stopDesignServer: () => Promise.resolve(),
}));

vi.mock("../src/vetd/design-session", () => ({
	DesignSession: class {
		dirPath: string;
		vetdPath: string;
		manifest: FakeSession["manifest"] = { frames: [] };
		listeners = new Set<(change: string) => void>();
		constructor(_ctx: unknown, path: string) {
			this.dirPath = path;
			this.vetdPath = path;
			mocks.sessions.push(this);
		}
		open(): Promise<void> {
			return Promise.resolve();
		}
		on(listener: (change: string) => void): { dispose(): void } {
			this.listeners.add(listener);
			return { dispose: () => this.listeners.delete(listener) };
		}
		dispose(): void {}
	},
}));

vi.mock("../src/notes/notes-store", () => ({
	NotesStore: class {
		load(): Promise<void> {
			return Promise.resolve();
		}
		dispose(): void {}
	},
}));

vi.mock("../src/notes/notes-visibility", () => ({
	useNotesVisibility: () => mocks.notesVisibility,
}));

vi.mock("../src/plugin-context", () => ({
	getPluginCtx: () => ({ fs: {}, ui: { setActivityPanelWidth: vi.fn() } }),
	notify: vi.fn(),
}));

vi.mock("../src/vetd/discover", () => ({ findVetdFiles: () => Promise.resolve(["C:/project/demo.vetd"]) }));
vi.mock("../src/vetd/scaffold", () => ({ scaffoldDesign: vi.fn() }));
vi.mock("../src/export/export-design", () => ({ exportDesign: vi.fn() }));
vi.mock("../src/canvas/cover-compose", () => ({ refreshCover: () => Promise.resolve() }));
vi.mock("../src/canvas/bridge-client", () => ({ BridgeHub: class {} }));
vi.mock("../src/canvas/DesignCanvas", () => ({
	DesignCanvas: ({
		modeToggle,
		onRunInteraction,
	}: {
		modeToggle: ReactNode;
		onRunInteraction(frameId: string): void;
	}) => {
		mocks.canvasRenders += 1;
		return (
			<div>
				{modeToggle}
				<button type="button" data-testid="run" onClick={() => onRunInteraction("login")} />
			</div>
		);
	},
}));
vi.mock("../src/interaction/InteractionView", () => ({
	InteractionView: ({ active, entry }: { active: boolean; entry: { frameId: string } | null }) => (
		<div data-testid="interaction" data-active={active} data-entry={entry?.frameId} />
	),
}));

import { CanvasTab } from "../src/canvas/CanvasTab";

let root: Root;
let host: HTMLDivElement;

async function flush(): Promise<void> {
	await act(async () => {
		for (let index = 0; index < 12; index += 1) await Promise.resolve();
	});
}

function interactButton(): HTMLButtonElement {
	const button = [...host.querySelectorAll("button")].find(
		(entry) =>
			entry.textContent?.includes("interaction.toggle.interaction") ||
			entry.getAttribute("aria-label") === "interaction.toggle.interaction",
	);
	if (!button) throw new Error("interaction toggle not rendered");
	return button;
}

/** 与真实 DesignSession 一样：整份换掉 manifest，再通知订阅者。 */
async function setFrames(frames: { id: string; x: number }[]): Promise<void> {
	const session = mocks.sessions.at(-1);
	if (!session) throw new Error("design session not opened");
	await act(async () => {
		session.manifest = { frames };
		for (const listener of session.listeners) listener("frames");
	});
}

beforeEach(() => {
	(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
	// Node 26 自带的全局 localStorage 会盖住 happy-dom 的实现，这里给一份内存版。
	const store = new Map<string, string>();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => store.get(key) ?? null,
		setItem: (key: string, value: string) => void store.set(key, value),
		removeItem: (key: string) => void store.delete(key),
		clear: () => store.clear(),
	});
	mocks.sessions.length = 0;
	mocks.canvasRenders = 0;
	mocks.setDockVisible = undefined;
	mocks.startDesignServer.mockReset();
	mocks.startDesignServer.mockImplementation(async (_ctx: unknown, dir: string) => ({
		port: 53114,
		whenExited: new Promise(() => undefined),
		handle: {},
		designDir: dir,
	}));
	host = document.createElement("div");
	document.body.appendChild(host);
	root = createRoot(host);
});

afterEach(async () => {
	await act(async () => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

it("enables Interact when the first frame lands on an already-open canvas, and disables it when none are left", async () => {
	await act(async () => root.render(<CanvasTab />));
	await flush();
	expect(interactButton().disabled).toBe(true);

	await setFrames([{ id: "home", x: 0 }]);
	expect(interactButton().disabled).toBe(false);

	await setFrames([]);
	expect(interactButton().disabled).toBe(true);
});

// 拖动 / 改尺寸会连续发 frames 事件，这一层不该跟着重渲染整块画布。
it("does not re-render the canvas for frame changes that keep the design non-empty", async () => {
	await act(async () => root.render(<CanvasTab />));
	await flush();
	await setFrames([{ id: "home", x: 0 }]);
	const renders = mocks.canvasRenders;

	for (let x = 1; x <= 20; x += 1) await setFrames([{ id: "home", x }]);
	await setFrames([{ id: "home", x: 20 }, { id: "detail", x: 500 }]);

	expect(mocks.canvasRenders).toBe(renders);
});

it("opens interaction mode on the frame it was run from", async () => {
	await act(async () => root.render(<CanvasTab />));
	await flush();
	await setFrames([{ id: "index", x: 0 }, { id: "login", x: 500 }]);
	expect(host.querySelector('[data-testid="interaction"]')).toBeNull();

	await act(async () => host.querySelector<HTMLButtonElement>('[data-testid="run"]')?.click());
	const view = host.querySelector<HTMLElement>('[data-testid="interaction"]');
	expect(view?.dataset.active).toBe("true");
	expect(view?.dataset.entry).toBe("login");
});

it("hides the floating conversation while trying the design out, and shows it again on the canvas", async () => {
	let dockVisible = true;
	mocks.setDockVisible = (visible) => {
		dockVisible = visible;
	};
	await act(async () => root.render(<CanvasTab />));
	await flush();
	await setFrames([{ id: "home", x: 0 }]);
	expect(dockVisible).toBe(true);

	await act(async () => interactButton().click());
	expect(dockVisible).toBe(false);

	const design = [...host.querySelectorAll("button")].find(
		(entry) =>
			entry.textContent?.includes("interaction.toggle.design") ||
			entry.getAttribute("aria-label") === "interaction.toggle.design",
	);
	await act(async () => design?.click());
	expect(dockVisible).toBe(true);
});
