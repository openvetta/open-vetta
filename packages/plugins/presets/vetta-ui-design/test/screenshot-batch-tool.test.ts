import type {
	PluginAgentToolHandler,
	PluginAgentToolRegistration,
	PluginContext,
	PluginFsApi,
} from "@vetta-org/plugin-sdk";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const inspectIssues = vi.hoisted(() => vi.fn(async () => []));

vi.mock("../src/vetd/inspect", async (importOriginal) => {
	const original = await importOriginal<typeof import("../src/vetd/inspect")>();
	return { ...original, inspectIssues };
});

// 无画布执行的外部边界：离屏截图与租用引擎（真实实现会起 vite）。
const offscreen = vi.hoisted(() => ({
	supported: vi.fn(() => false),
	capture: vi.fn(async (request: { port: number; frameId: string }) => ({
		dataUrl: `data:image/jpeg;base64,${btoa(`${request.port}:${request.frameId}`)}`,
		probe: null,
	})),
}));
vi.mock("../src/canvas/offscreen-raster", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/canvas/offscreen-raster")>()),
	offscreenRasterSupported: offscreen.supported,
	captureFrameOffscreen: offscreen.capture,
}));
const engine = vi.hoisted(() => ({ release: vi.fn(), lease: vi.fn() }));
vi.mock("../src/engine/engine-manager", async (importOriginal) => ({
	...(await importOriginal<typeof import("../src/engine/engine-manager")>()),
	leaseDesignServer: engine.lease,
}));

import { setCanvasController, setDisplayedConversation } from "../src/canvas/design-runtime";
import { registerDesignTools } from "../src/tools";

let screenshotHandler: PluginAgentToolHandler<{ frame?: string; frames?: string[]; all?: boolean }>;
const captureFrame = vi.fn(async (frameId: string) => `data:image/jpeg;base64,${frameId.toUpperCase()}`);

const openActivityTab = vi.fn();
const LANDING = "C:/work/landing.vetd";
/** 后台会话那份设计的源码，只读快照从 ctx.fs 读（与画布同一个 fs）。 */
const landingFiles = new Map([
	[`${LANDING}/design.json`, JSON.stringify({ version: 2, type: "vetta-design", frames: [] })],
	[`${LANDING}/frames/hero.tsx`, 'export const frame = { width: 1440, height: 900, title: "Hero" };\nexport default function Hero() { return <div /> }'],
	[`${LANDING}/theme.css`, "@theme {}"],
	[`${LANDING}/package.json`, "{}"],
]);
const writes: string[] = [];
const memoryFs = (files: Map<string, string>) =>
	({
		readDir: async (dirPath: string) => {
			if (dirPath.endsWith("/.snapshots")) return [];
			return [...files.keys()]
				.filter((path) => path.startsWith(`${dirPath}/`) && !path.slice(dirPath.length + 1).includes("/"))
				.map((path) => ({ name: path.slice(dirPath.length + 1), path, isDirectory: false, size: 1, modifiedAt: 1 }));
		},
		readFile: async (path: string) => {
			const content = files.get(path);
			if (content === undefined) throw new Error(`missing: ${path}`);
			return { content, encoding: "utf8" as const };
		},
		writeFile: async (path: string) => {
			writes.push(path);
		},
		stat: async () => null,
		watchDirectory: () => ({ dispose() {} }),
	}) as unknown as PluginFsApi;

beforeEach(() => {
	inspectIssues.mockClear();
	captureFrame.mockClear();
	openActivityTab.mockClear();
	offscreen.supported.mockReset().mockReturnValue(false);
	offscreen.capture.mockClear();
	engine.release.mockReset();
	engine.lease.mockReset().mockResolvedValue({ port: 5555, release: engine.release });
	writes.length = 0;
	// 用户正在看这个会话，画布开在同一项目：前台会话的工具复用画布（见 vetd/design-target）。
	setDisplayedConversation({ id: "session-1", cwd: "C:/work" });
	setCanvasController({
		cwd: "C:/work",
		port: 4321,
		captureFrame,
		session: {
			vetdPath: "C:/work/design.vetd",
			dirPath: "C:/work/design.vetd",
			manifest: {
				version: 1,
				type: "vetta-design",
				canvas: { x: 0, y: 0, zoom: 1 },
				frames: [
					{
						id: "login",
						file: "frames/login.tsx",
						x: 0,
						y: 0,
						width: 390,
						height: 844,
						title: "Login",
						meta: { width: 390, height: 844, title: "Login" },
					},
					{
						id: "detail",
						file: "frames/detail.tsx",
						x: 430,
						y: 0,
						width: 390,
						height: 844,
						title: "Detail",
						meta: { width: 390, height: 844, title: "Detail" },
					},
				],
			},
		} as never,
		notes: { notes: [] } as never,
		resolveNoteElements: vi.fn(),
		openDesign: vi.fn(),
	});
	const ctx = {
		agent: {
			registerTool: (registration: PluginAgentToolRegistration) => {
				if (registration.name === "vetd_screenshot") {
					screenshotHandler = registration.handler as typeof screenshotHandler;
				}
				return { dispose: () => {} };
			},
		},
		ui: { openActivityTab, setActivityPanelWidth: vi.fn() },
		fs: memoryFs(landingFiles),
	} as unknown as PluginContext;
	registerDesignTools(ctx);
});

afterEach(() => setCanvasController(null));

it("checks sources once and captures every member of one batch", async () => {
	const files = new Map([
		["C:/work/design.vetd/frames/login.tsx", "export default function Login() { return <div /> }"] ,
		["C:/work/design.vetd/frames/detail.tsx", "export default function Detail() { return <div /> }"] ,
		["C:/work/design.vetd/theme.css", "@theme {}"],
		["C:/work/design.vetd/package.json", "{}"],
	]);
	const writes: string[] = [];
	const fs = {
		readDir: async (dirPath: string) => {
			if (dirPath.endsWith("/.snapshots")) return [];
			return [...files.keys()]
				.filter((path) => path.startsWith(`${dirPath}/`) && !path.slice(dirPath.length + 1).includes("/"))
				.map((path) => ({
					name: path.slice(dirPath.length + 1),
					path,
					isDirectory: false,
					size: 1,
					modifiedAt: 1,
				}));
		},
		readFile: async (path: string) => {
			const content = files.get(path);
			if (content === undefined) throw new Error(`missing: ${path}`);
			return { content, encoding: "utf8" as const };
		},
		writeFile: async (path: string) => {
			writes.push(path);
		},
		stat: async () => null,
	} as unknown as PluginFsApi;

	const result = (await screenshotHandler({
		host: { fs },
		session: { id: "session-1", cwd: "C:/work" },
		trigger: { input: { frames: ["login", "detail"] } },
	} as never)) as {
		ok: boolean;
		frames: { frame: string; path: string }[];
	};

	expect(result.ok).toBe(true);
	expect(result.frames.map((frame) => frame.frame)).toEqual(["login", "detail"]);
	expect(inspectIssues).toHaveBeenCalledTimes(1);
	expect(captureFrame).toHaveBeenCalledTimes(2);
	expect(writes.filter((path) => path.includes("/.snapshots/")).length).toBeGreaterThanOrEqual(2);
});

// 同时开着两个会话：用户在看 session-1（画布开着 design.vetd），session-2 在后台做 landing。
it("后台会话截自己那份设计：不挂画布、离屏渲染，结果落在自己的设计里，不碰面板", async () => {
	offscreen.supported.mockReturnValue(true);

	const result = (await screenshotHandler({
		host: { fs: memoryFs(landingFiles) },
		session: { id: "session-2", cwd: "C:/work" },
		trigger: { input: { frame: "hero", design: LANDING } },
	} as never)) as { ok: boolean; path: string; cards: { props: Record<string, unknown> }[] };

	expect(result.ok).toBe(true);
	expect(result.path.startsWith(`${LANDING}/.snapshots/`)).toBe(true);
	expect(engine.lease).toHaveBeenCalledWith(expect.anything(), LANDING);
	expect(offscreen.capture).toHaveBeenCalledWith(expect.objectContaining({ port: 5555, frameId: "hero", width: 1440, height: 900 }));
	expect(captureFrame).not.toHaveBeenCalled();
	expect(engine.release).toHaveBeenCalledTimes(1);
	expect(openActivityTab).not.toHaveBeenCalled();
	// 只读快照不写 design.json：画布随后打开 landing 时不会和它抢着写。
	expect(writes.filter((path) => path.endsWith("/design.json"))).toEqual([]);
});

it("后台会话截不存在于自己设计里的帧时，按自己设计的帧报错，而不是画布那份", async () => {
	offscreen.supported.mockReturnValue(true);

	const result = (await screenshotHandler({
		host: { fs: memoryFs(landingFiles) },
		session: { id: "session-2", cwd: "C:/work" },
		trigger: { input: { frame: "login", design: LANDING } },
	} as never)) as { ok: boolean; error: string };

	expect(result.ok).toBe(false);
	expect(result.error).toMatch(/Available frames: hero/);
});

it("引擎起不来时如实报错并允许重试", async () => {
	offscreen.supported.mockReturnValue(true);
	engine.lease.mockRejectedValueOnce(new Error("npm install failed"));

	const result = (await screenshotHandler({
		host: { fs: memoryFs(landingFiles) },
		session: { id: "session-2", cwd: "C:/work" },
		trigger: { input: { frame: "hero", design: LANDING } },
	} as never)) as { ok: boolean; retryable: boolean; error: string };

	expect(result).toMatchObject({ ok: false, retryable: true });
	expect(result.error).toMatch(/npm install failed/);
});

it("旧宿主上后台会话截图直接说明要打开画布，不再请求打开后让 agent 空转重试", async () => {
	const result = (await screenshotHandler({
		host: { fs: memoryFs(landingFiles) },
		session: { id: "session-2", cwd: "C:/work" },
		trigger: { input: { frame: "hero", design: LANDING } },
	} as never)) as { ok: boolean; error: string };

	expect(result.ok).toBe(false);
	expect(result).not.toHaveProperty("retryable");
	expect(result.error).toMatch(/open this conversation and the Design tab/);
	expect(openActivityTab).not.toHaveBeenCalled();
	expect(engine.lease).not.toHaveBeenCalled();
});
