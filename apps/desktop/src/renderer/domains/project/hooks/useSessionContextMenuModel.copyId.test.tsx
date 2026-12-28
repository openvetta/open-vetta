// @vitest-environment jsdom
import {
	type BatchProject,
	batchProjectsAtom,
	projectsAtom,
	type SessionInfo,
	sessionsMapAtom,
	toastsAtom,
} from "@shared/store/atoms";
import { act, cleanup, renderHook } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionContextMenuModel } from "./useSessionContextMenuModel";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));

const PROJECT = "/work/widgets";
const CONVERSATIONS = "/home/.vetta/conversation";
const SESSION_ID = "eff64632-38b2-4a62-bdff-c15fbcbe5c89";
const FILE = "ZWZmNjQ2MzItMzhiMi00YTYyLWJkZmYtYzE1ZmJjYmU1Yzg5.conversation.jsonl";
const WORKSPACE_ID = "d80e8d06-12a3-4d0d-a24a-27d119a7af8b";
const store = getDefaultStore();
const writeText = vi.fn(async (_text: string) => undefined);

const session = (id: string, path: string, cwd: string): SessionInfo => ({
	id,
	path,
	cwd,
	firstMessage: "hi",
	modifiedAt: 1,
});
const projectSession = session(SESSION_ID, `/s/widgets/${FILE}`, PROJECT);
const conversation = session(SESSION_ID, `/s/chat/${FILE}`, `${CONVERSATIONS}/${WORKSPACE_ID}`);

beforeEach(() => {
	writeText.mockClear();
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			config: { get: async () => ({ projects: [], archivedProjects: [] }), onProjectsChanged: () => () => {} },
			im: { onSessionChanged: () => () => {} },
			session: { listRunning: async () => [], listSessions: async () => [], onSessionsChanged: () => () => {} },
		},
	});
	store.set(toastsAtom, []);
	store.set(batchProjectsAtom, []);
	store.set(projectsAtom, [
		{ cwd: PROJECT, name: "Widgets", sessionCount: 1, type: "normal" },
		{ cwd: CONVERSATIONS, name: "Conversations", sessionCount: 1, type: "normal", isDefault: true },
	]);
	store.set(
		sessionsMapAtom,
		new Map([
			[PROJECT, [projectSession]],
			[CONVERSATIONS, [conversation]],
		]),
	);
});
afterEach(cleanup);

async function copyFrom(target: SessionInfo) {
	const onClose = vi.fn();
	const { result } = renderHook(() => useSessionContextMenuModel(target, true, false, onClose, vi.fn()));
	await act(async () => result.current.onCopySessionId?.());
	expect(onClose).toHaveBeenCalledOnce();
	return {
		label: result.current.labels.copySessionId,
		copied: writeText.mock.calls[0]?.[0],
		toast: store.get(toastsAtom).at(-1),
	};
}

describe("copying a session id from the sidebar menu", () => {
	it("copies a project session's id", async () => {
		const { label, copied, toast } = await copyFrom(projectSession);
		expect(label).toBe("contextMenu.copyProjectSessionId");
		expect(copied).toBe(SESSION_ID);
		expect(toast).toMatchObject({ variant: "success", message: "contextMenu.projectSessionIdCopied" });
	});

	it("copies a conversation's own id, not the uuid of its working directory", async () => {
		const { label, copied, toast } = await copyFrom(conversation);
		expect(label).toBe("contextMenu.copyConversationId");
		expect(copied).toBe(SESSION_ID);
		expect(toast?.message).toBe("contextMenu.conversationIdCopied");
	});

	it("copies the session id of a batch task, whose row carries the task id", async () => {
		const path = `C:\\s\\batch\\${FILE}`;
		const batch: BatchProject = {
			id: "batch-1",
			name: "Batch",
			prompt: "",
			concurrency: 1,
			createdAt: 1,
			updatedAt: 1,
			tasks: [
				{
					id: "task-1",
					name: "Task",
					cwd: "/batch/1",
					sourcePath: "/src",
					status: "completed",
					sessionPath: path,
					createdAt: 1,
					updatedAt: 1,
				},
			],
		};
		store.set(batchProjectsAtom, [batch]);
		const { label, copied } = await copyFrom(session("task-1", path, "/batch/1"));
		expect(label).toBe("contextMenu.copyProjectSessionId");
		expect(copied).toBe(SESSION_ID);
	});

	it("falls back to the listed id for legacy session files", async () => {
		const { copied } = await copyFrom(session("legacy-id", "/s/2026-03-30T07-33-40-795Z_legacy-id.jsonl", PROJECT));
		expect(copied).toBe("legacy-id");
	});

	it("says so when the clipboard refuses", async () => {
		writeText.mockRejectedValueOnce(new Error("denied"));
		const { toast } = await copyFrom(conversation);
		expect(toast).toMatchObject({ variant: "error", message: "contextMenu.copySessionIdFailed" });
	});
});
