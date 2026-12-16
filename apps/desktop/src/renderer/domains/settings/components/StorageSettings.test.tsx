// @vitest-environment jsdom
/** 设置 → 存储空间：看到占用构成 → 确认后清理；让 Vetta 清理会跳到新会话页并预填请求。 */
import type { StorageScan } from "@preload/api";
import { confirmDialogAtom, defaultConversationCwdAtom, runningSessionPathsAtom } from "@shared/store/atoms";
import { activeSessionAtom, openSessionFnRef, sendMessageFnRef } from "@shared/store/chat-atoms";
import {
	loadSessionInputDraft,
	newSessionInputDraftKey,
	prefillNewSessionInputDraft,
	sessionInputDraftMapAtom,
} from "@shared/store/session-input-draft";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const opened = vi.hoisted(() => [] as unknown[]);
const models = vi.hoisted(() => ({ options: [{ key: "a/b" }] as unknown[] }));
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		i18n: { language: "zh" },
		t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${Object.values(values).join(" ")}` : key),
	}),
}));
vi.mock("@shared/i18n", () => ({ i18n: { t: (key: string) => key } }));
const route = vi.hoisted(() => ({ search: {} as Record<string, string> }));
vi.mock("@tanstack/react-router", () => ({
	useNavigate: () => (target: unknown) => opened.push(target),
	useSearch: () => route.search,
}));
const deleted = vi.hoisted(() => [] as string[]);
vi.mock("@domains/project/hooks/useProjects", () => ({
	useProjectActions: () => ({
		deleteSession: async (_cwd: string, path: string) => void deleted.push(path),
		removeProject: async () => {
			throw new Error("Project not found");
		},
	}),
}));
vi.mock("@shared/components/ModelSelect", () => ({ useModelOptions: () => models }));

const { StorageSettings } = await import("./StorageSettings");

const GB = 1024 ** 3;
const base = { lastActiveAt: null, disposal: "delete", restoreCommand: null } as const;
const scan: StorageScan = {
	scannedAt: 1,
	home: "/home/.vetta",
	totalBytes: 17 * GB,
	groups: [
		{ id: "knowledge", bytes: 10 * GB },
		{ id: "runtimes", bytes: 2 * GB },
	],
	candidates: [
		{ ...base, evidence: [], id: "npm", kind: "npm-cache", group: "runtimes", path: "a", bytes: 3 * GB, tier: "manual" },
		{ ...base, evidence: [], id: "app", kind: "app-cache", group: "app", path: "b", bytes: GB, tier: "manual", blocked: "running-session" },
		{ ...base, evidence: [], id: "deps", kind: "dependencies", group: "projects", path: "c", bytes: GB, tier: "review" },
	],
	largest: [],
	explorer: {
		totalBytes: 2 * GB,
		owners: [
			{
				path: "conversation/x",
				group: "conversations",
				bytes: GB,
				lastActiveAt: null,
				sessionPath: "/s/x.jsonl",
				children: [],
			},
			{ path: "workspace/site", group: "projects", bytes: GB, lastActiveAt: null, children: [] },
		],
	},
};

/** 记录实际效果的假宿主：清掉的条目会从下一次扫描结果里消失。 */
let cleaned: string[] = [];
let trashed: string[] = [];
let trashFailure: "in-use" | null = null;
const storage = {
	scan: async () => ({
		...scan,
		totalBytes: scan.totalBytes - (cleaned.includes("npm") ? 3 * GB : 0),
		candidates: scan.candidates.filter((item) => !cleaned.includes(item.id)),
	}),
	getLastScan: async () => null,
	trashOwner: async (path: string) => {
		if (!trashFailure) trashed.push(path);
		return trashFailure;
	},
	clean: async (ids: string[]) => {
		cleaned.push(...ids);
		return { freedBytes: 3 * GB, trashedBytes: 0, items: [] };
	},
};
const store = getDefaultStore();

beforeEach(() => {
	cleaned = [];
	trashed = [];
	trashFailure = null;
	opened.length = 0;
	route.search = {};
	deleted.length = 0;
	store.set(runningSessionPathsAtom, new Set<string>());
	models.options = [{ key: "a/b" }];
	store.set(defaultConversationCwdAtom, "/home/.vetta/conversation");
	store.set(confirmDialogAtom, null);
	store.set(activeSessionAtom, null);
	store.set(sessionInputDraftMapAtom, {});
	(window as unknown as { vetta: unknown }).vetta = {
		storage,
		session: { listSessions: async () => [{ path: "/s/x.jsonl", name: "行业调研", firstMessage: "" }] },
		conversationTags: { forgetConversations: async () => undefined },
		shell: { showItemInFolder: async () => undefined },
		config: { get: async () => ({}), set: async () => undefined },
	};
});

afterEach(() => {
	cleanup();
	openSessionFnRef.current = null;
	sendMessageFnRef.current = null;
});

describe("存储空间设置页", () => {
	it("展示内容与缓存的占用，不含运行环境；确认后只清理可手动清理且未被占用的条目，并重新计算", async () => {
		const user = userEvent.setup();
		render(<StorageSettings />);
		expect(await screen.findByText("14.0 GB")).toBeTruthy();
		expect(screen.getByText("storage.blocked")).toBeTruthy();

		await user.click(await screen.findByRole("button", { name: "storage.clean 3.00 GB" }));
		expect(cleaned).toEqual([]);
		act(() => store.get(confirmDialogAtom)?.onConfirm(false));

		expect(await screen.findByText("storage.cleaned 3.00 GB")).toBeTruthy();
		expect(cleaned).toEqual(["npm"]);
		await waitFor(() => expect(screen.queryByRole("button", { name: "storage.clean 3.00 GB" })).toBeNull());
		expect(await screen.findByText("11.0 GB")).toBeTruthy();
	});

	it("取消勾选的内容不会被清理", async () => {
		const user = userEvent.setup();
		render(<StorageSettings />);
		await screen.findByRole("button", { name: "storage.clean 3.00 GB" });
		await user.click(screen.getByRole("checkbox", { name: "storage.actions.downloads.title" }));
		expect(screen.getByRole("button", { name: "storage.confirmAction" })).toHaveProperty("disabled", true);
	});

	it("确认后删除整个对话；正在运行的对话不提供删除", async () => {
		const user = userEvent.setup();
		render(<StorageSettings />);
		await user.click(screen.getByRole("button", { name: "storage.tabs.content" }));
		await user.click(await screen.findByRole("button", { name: "storage.delete 行业调研" }));
		expect(deleted).toEqual([]);
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));
		expect(deleted).toEqual(["/s/x.jsonl"]);

		act(() => store.set(runningSessionPathsAtom, new Set(["/s/x.jsonl"])));
		expect(screen.queryByRole("button", { name: "storage.delete 行业调研" })).toBeNull();
	});

	it("确认后把项目移到废纸篓；正在使用时说明原因且不删除", async () => {
		route.search = { section: "storage-largest" };
		trashFailure = "in-use";
		const user = userEvent.setup();
		render(<StorageSettings />);
		await user.click(await screen.findByRole("button", { name: "storage.delete site" }));
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));
		expect(screen.getByRole("alert").textContent).toBe("storage.trashBusy site");

		trashFailure = null;
		await user.click(screen.getByRole("button", { name: "storage.delete site" }));
		expect(trashed).toEqual([]);
		await act(async () => store.get(confirmDialogAtom)?.onConfirm(false));
		expect(trashed).toEqual(["workspace/site"]);
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("从设置搜索跳到「占用最大的对话和项目」时直接显示会话标签页", async () => {
		route.search = { section: "storage-largest" };
		render(<StorageSettings />);
		expect(document.getElementById("storage-largest")).toBeTruthy();
		expect(await screen.findByRole("button", { name: "storage.reveal 行业调研" })).toBeTruthy();
	});

	it("让 Vetta 清理：跳到新会话页并预填请求，不发送；原有草稿保留，重复点击不重复填", async () => {
		const user = userEvent.setup();
		const cwd = "/home/.vetta/conversation";
		const draft = () => loadSessionInputDraft(newSessionInputDraftKey(cwd)).text;
		const sent: unknown[] = [];
		sendMessageFnRef.current = async (...args) => void sent.push(args);
		render(<StorageSettings />);
		const button = screen.getByRole("button", { name: "storage.assistAction" });
		await user.click(button);
		expect(draft()).toBe("settings:storage.assistMessage");
		expect(opened).toEqual([{ to: "/new-session/$cwd", params: { cwd: encodeURIComponent(cwd) } }]);

		prefillNewSessionInputDraft(cwd, "写到一半");
		await user.click(button);
		await user.click(button);
		expect(draft()).toBe("settings:storage.assistMessage\n\n写到一半");
		expect(sent).toEqual([]);
	});

	it("没有模型时按钮改为去配置模型，缓存清理仍可用", async () => {
		models.options = [];
		const user = userEvent.setup();
		render(<StorageSettings />);
		expect(await screen.findByRole("button", { name: "storage.clean 3.00 GB" })).toHaveProperty("disabled", false);
		await user.click(screen.getByRole("button", { name: "storage.assistSetupModel" }));
		expect(opened).toMatchObject([{ params: { tab: "models" } }]);
	});
});
