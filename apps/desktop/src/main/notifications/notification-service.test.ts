import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "../../shared/notification-preferences.js";

const mocks = vi.hoisted(() => {
	class Notification {
		static instances: Notification[] = [];
		static isSupported = vi.fn(() => true);
		readonly options: Record<string, unknown>;
		on = vi.fn();
		show = vi.fn();
		close = vi.fn();
		constructor(options: Record<string, unknown>) {
			this.options = options;
			Notification.instances.push(this);
		}
	}
	return {
		Notification,
		readConfigSync: vi.fn(),
		isFocused: vi.fn(() => false),
		send: vi.fn(),
		dock: { label: "", bounces: 0 },
	};
});

vi.mock("electron", () => ({
	Notification: mocks.Notification,
	app: {
		dock: {
			setBadge: (label: string) => {
				mocks.dock.label = label;
			},
			bounce: () => {
				mocks.dock.bounces += 1;
			},
		},
	},
}));
vi.mock("../ipc/fs.js", () => ({ readConfigSync: mocks.readConfigSync }));
vi.mock("../i18n/index.js", () => ({ mainT: (key: string) => key }));
vi.mock("../window-manager.js", () => ({
	getMainWindow: () => ({ isFocused: mocks.isFocused }),
	iconPath: { win32: "icon", darwin: "icon", linux: "icon" },
	showMainWindow: vi.fn(),
	waitForMainWindowRendererReady: async () => {},
}));

const service = await import("./notification-service.js");

beforeEach(() => {
	mocks.Notification.instances.length = 0;
	mocks.send.mockReset();
	mocks.isFocused.mockReturnValue(false);
	mocks.readConfigSync.mockReturnValue({
		notificationsEnabled: true,
		notificationPreferences: {
			...DEFAULT_NOTIFICATION_PREFERENCES,
			events: {
				...DEFAULT_NOTIFICATION_PREFERENCES.events,
				completed: { systemEnabled: true, soundId: "soft-chime" },
			},
		},
	});
	service.setNotificationWebContents({ isDestroyed: () => false, send: mocks.send } as never);
	service.setForegroundSessionPath(null);
});

describe("agent notification delivery", () => {
	it("uses a silent system banner and independently dispatches the configured sound", async () => {
		await service.notify({
			type: "agent-turn-complete",
			sessionPath: "missing-session.jsonl",
			cwd: "C:/project",
			outcome: "completed",
		});

		expect(mocks.send).toHaveBeenCalledWith(service.NOTIFICATION_SOUND_CHANNEL, {
			soundId: "soft-chime",
			volume: 60,
		});
		expect(mocks.Notification.instances).toHaveLength(1);
		expect(mocks.Notification.instances[0]?.options.silent).toBe(true);
		expect(mocks.Notification.instances[0]?.show).toHaveBeenCalled();
	});

	it("can play a sound when the system banner is globally disabled", async () => {
		mocks.readConfigSync.mockReturnValue({
			notificationsEnabled: false,
			notificationPreferences: {
				...DEFAULT_NOTIFICATION_PREFERENCES,
				events: {
					...DEFAULT_NOTIFICATION_PREFERENCES.events,
					completed: { systemEnabled: true, soundId: "crystal-bell" },
				},
			},
		});
		await service.notify({
			type: "agent-turn-complete",
			sessionPath: "missing-session.jsonl",
			cwd: "C:/project",
			outcome: "completed",
		});
		expect(mocks.send).toHaveBeenCalled();
		expect(mocks.Notification.instances).toHaveLength(0);
	});
});

describe("plugin notifications", () => {
	const openView = { viewId: "main", params: { site: "acme" } };
	const send = (pluginId: string, view?: typeof openView) =>
		service.notify({ type: "plugin", pluginId, title: "SEO", message: "掉出索引", openView: view });
	const click = async () => {
		const instance = mocks.Notification.instances.at(-1);
		instance?.on.mock.calls.find(([event]) => event === "click")?.[1]();
		await Promise.resolve();
		await Promise.resolve();
	};

	it("opens the plugin's own view on click, or only brings the app forward without one", async () => {
		await send("seo", openView);
		expect(mocks.Notification.instances[0]?.options).toMatchObject({ title: "SEO", body: "掉出索引" });
		await click();
		expect(mocks.send.mock.lastCall).toEqual([
			service.NOTIFICATION_NAVIGATE_CHANNEL,
			{ type: "plugin-view", pluginId: "seo", ...openView },
		]);

		mocks.send.mockReset();
		await send("seo");
		await click();
		expect(mocks.send.mock.calls).toEqual([]);
	});

	it("stays quiet while the user is looking at Vetta or turned notifications off, without using up the limit", async () => {
		mocks.isFocused.mockReturnValue(true);
		for (let index = 0; index < 6; index++) await send("quiet");
		mocks.isFocused.mockReturnValue(false);
		mocks.readConfigSync.mockReturnValue({ notificationsEnabled: false });
		await send("quiet");
		expect(mocks.Notification.instances).toHaveLength(0);

		mocks.readConfigSync.mockReturnValue({ notificationsEnabled: true });
		for (let index = 0; index < 7; index++) await send("quiet");
		expect(mocks.Notification.instances).toHaveLength(5);
	});
});

describe("Dock attention badge", () => {
	let svc: typeof service;

	beforeEach(async () => {
		// 计数是模块级状态，每个用例换一份新的服务实例。
		vi.resetModules();
		svc = await import("./notification-service.js");
		svc.setNotificationWebContents({ isDestroyed: () => false, send: mocks.send } as never);
		mocks.dock.label = "";
		mocks.dock.bounces = 0;
	});

	const complete = (sessionPath: string, outcome: "completed" | "error" = "completed") =>
		svc.notify({ type: "agent-turn-complete", sessionPath, cwd: "C:/project", outcome });
	const ask = (sessionPath: string) => svc.notify({ type: "agent-question-pending", sessionPath, cwd: "C:/project" });

	it("counts finished sessions while away and clears each one when it is opened", async () => {
		await complete("a.jsonl");
		await complete("b.jsonl", "error");
		expect(mocks.dock.label).toBe("2");
		expect(mocks.dock.bounces).toBe(0);

		// 用户切回 Vetta 并打开 a。
		mocks.isFocused.mockReturnValue(true);
		svc.handleMainWindowFocused();
		svc.setForegroundSessionPath("a.jsonl");
		expect(mocks.dock.label).toBe("1");

		svc.setForegroundSessionPath("b.jsonl");
		expect(mocks.dock.label).toBe("");
	});

	it("bounces for a pending question and clears it on open even if it is still unanswered", async () => {
		await ask("q.jsonl");
		expect(mocks.dock.label).toBe("1");
		expect(mocks.dock.bounces).toBe(1);

		// 同一会话随后又跑完：仍只算一个，也不再跳。
		await complete("q.jsonl");
		expect(mocks.dock).toEqual({ label: "1", bounces: 1 });

		mocks.isFocused.mockReturnValue(true);
		svc.setForegroundSessionPath("q.jsonl");
		expect(mocks.dock.label).toBe("");
	});

	it("does not count events in the session the user is focused on", async () => {
		mocks.isFocused.mockReturnValue(true);
		svc.setForegroundSessionPath("open.jsonl");
		await ask("open.jsonl");
		await complete("open.jsonl");

		expect(mocks.dock.label).toBe("");
		expect(mocks.dock.bounces).toBe(0);
	});

	it("counts the selected session while the window is in the background and clears it on refocus", async () => {
		svc.setForegroundSessionPath("current.jsonl");
		await complete("current.jsonl");
		expect(mocks.dock.label).toBe("1");

		mocks.isFocused.mockReturnValue(true);
		svc.handleMainWindowFocused();
		expect(mocks.dock.label).toBe("");
	});

	it("keeps counting when system banners are turned off", async () => {
		mocks.readConfigSync.mockReturnValue({
			notificationsEnabled: false,
			notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
		});
		await complete("a.jsonl");

		expect(mocks.Notification.instances).toHaveLength(0);
		expect(mocks.dock.label).toBe("1");
	});

	it("ignores remote-control notifications and forgets deleted sessions", async () => {
		await svc.notify({ type: "remote-pairing-request", deviceName: "Phone", code: "123456" });
		expect(mocks.dock.label).toBe("");

		await complete("project/a.jsonl");
		expect(mocks.dock.label).toBe("1");
		svc.forgetDeletedSessionAttention((path) => path.startsWith("project/"));
		expect(mocks.dock.label).toBe("");
	});
});

describe("session title resolution", () => {
	it("reads v2 session.name.set from the head of a large conversation file", async () => {
		const dir = await mkdtemp(join(tmpdir(), "vetta-notif-title-"));
		try {
			const sessionPath = join(dir, "large.conversation.jsonl");
			const lines = [
				JSON.stringify({ recordType: "conversation.header", schemaVersion: 2, sessionId: "s1", createdAt: 1 }),
				JSON.stringify({
					recordType: "conversation.document.operation",
					schemaVersion: 2,
					revision: 2,
					command: { type: "session.name.set", name: "雨后黄昏日式小巷3D场景" },
				}),
				// Append > 128 KB payload to simulate inline base64 images
				JSON.stringify({ recordType: "conversation.event", payload: "x".repeat(140_000) }),
			];
			await writeFile(sessionPath, `${lines.join("\n")}\n`, "utf8");

			await service.notify({
				type: "agent-turn-complete",
				sessionPath,
				cwd: dir,
				outcome: "completed",
			});

			expect(mocks.Notification.instances).toHaveLength(1);
			expect(mocks.Notification.instances[0]?.options.title).toBe("雨后黄昏日式小巷3D场景");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("falls back to first v2 user message when no session name exists in head", async () => {
		const dir = await mkdtemp(join(tmpdir(), "vetta-notif-title-"));
		try {
			const sessionPath = join(dir, "unnamed.conversation.jsonl");
			const lines = [
				JSON.stringify({ recordType: "conversation.header", schemaVersion: 2, sessionId: "s2", createdAt: 1 }),
				JSON.stringify({
					recordType: "conversation.event",
					schemaVersion: 2,
					sequence: 1,
					event: {
						type: "message.appended",
						message: { role: "user", content: [{ type: "text", text: "@scene.html\n实现日式小巷" }] },
					},
				}),
			];
			await writeFile(sessionPath, `${lines.join("\n")}\n`, "utf8");

			await service.notify({
				type: "agent-turn-complete",
				sessionPath,
				cwd: dir,
				outcome: "completed",
			});

			expect(mocks.Notification.instances).toHaveLength(1);
			expect(mocks.Notification.instances[0]?.options.title).toBe("实现日式小巷");
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
