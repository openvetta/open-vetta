// @vitest-environment jsdom
import type { InputSegment } from "@shared/lib/input-tokens";
import { inputSegmentsAtom } from "@shared/store/chat-atoms";
import { EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { toastsAtom } from "@shared/store/toast-atoms";
import { act, renderHook } from "@testing-library/react";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import { getDefaultStore } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { swarmMember, swarmView } from "./swarm-fixtures.test-support";
import { readSwarmDirective, swarmMentionItems } from "./swarm-mentions";
import { useSwarmComposer } from "./useSwarmComposer";

const editor = vi.hoisted(() => ({
	insertMemberToken: vi.fn(),
	replaceInputSegments: vi.fn(),
	focusInputEditor: vi.fn(),
}));
vi.mock("@domains/conversation/components/input-bar/editor/inputEditorHandle", () => editor);
vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
		i18n: { language: "en" },
	}),
}));

const store = getDefaultStore();
const directMessage = vi.fn();
const VIEW = swarmView({
	members: [
		swarmMember("ui", { colorIndex: 1, title: "Polish the UI" }),
		swarmMember("api", { colorIndex: 0 }),
		swarmMember("old", { colorIndex: 2, state: { kind: "retired" } }),
	],
});

const apiToken: InputSegment = { kind: "member", memberId: "swarm:api", handle: "api", label: "api" };
const draft = (...segments: InputSegment[]) => act(() => store.set(inputSegmentsAtom, segments));

function showSwarm(view: CodingAgentSwarmView | null) {
	act(() => store.set(swarmSessionAtom("runtime-1"), { ...EMPTY_SWARM_SESSION, view }));
}

describe("@ a worker", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		Object.assign(window, { vetta: { session: { swarm: { directMessage } } } });
		store.set(toastsAtom, []);
		store.set(inputSegmentsAtom, []);
		showSwarm(VIEW);
	});

	it("lists the workers that have not retired, in spawn order, only while the swarm runs", () => {
		expect(swarmMentionItems(VIEW).map((item) => [item.name, item.meta])).toEqual([
			["@api", undefined],
			["@ui", "Polish the UI"],
		]);
		expect(swarmMentionItems(swarmView({ phase: { kind: "ended", at: 9 }, members: VIEW.members }))).toEqual([]);
		expect(swarmMentionItems(null)).toEqual([]);
	});

	it("reads who a draft is for and what it says", () => {
		expect(readSwarmDirective([{ kind: "text", text: "hi " }, apiToken, { kind: "text", text: " keep the column " }])).toEqual({
			worker: "api",
			text: "hi  keep the column",
		});
		expect(readSwarmDirective([{ kind: "member", memberId: "lead", handle: "lead", label: "Lead" }])).toBeNull();
	});

	it("puts a worker token in the draft when the user picks a worker", () => {
		const { result } = renderHook(() => useSwarmComposer("runtime-1"));
		const api = result.current.atItems[0]!;
		expect(result.current.selectAtItem(api)).toBe(true);
		expect(editor.insertMemberToken.mock.calls).toEqual([
			["swarm:api", "api", "api", api.avatar, undefined, { replaceTrigger: true }, getDefaultStore()],
		]);
		expect(result.current.selectAtItem({ ...api, kind: "team-member" })).toBe(false);
	});

	it("sends a draft that names a worker to that worker and clears it", async () => {
		directMessage.mockResolvedValueOnce({ ok: true });
		const { result } = renderHook(() => useSwarmComposer("runtime-1"));
		draft(apiToken, { kind: "text", text: " keep the old column" });
		let routed = false;
		await act(async () => {
			routed = await result.current.sendDirective();
		});
		expect(routed).toBe(true);
		expect(directMessage.mock.calls).toEqual([["runtime-1", "api", "keep the old column"]]);
		expect(editor.replaceInputSegments.mock.calls).toEqual([[[], getDefaultStore()]]);
	});

	it("leaves a draft without a worker to the coordinator", async () => {
		const { result } = renderHook(() => useSwarmComposer("runtime-1"));
		draft({ kind: "text", text: "plan the next step" });
		let routed = true;
		await act(async () => {
			routed = await result.current.sendDirective();
		});
		expect(routed).toBe(false);
		expect(directMessage.mock.calls).toEqual([]);
	});

	it("keeps the draft and says why when the swarm is paused", async () => {
		directMessage.mockResolvedValueOnce({ ok: false, error: "swarm-not-running" });
		const { result } = renderHook(() => useSwarmComposer("runtime-1"));
		draft(apiToken, { kind: "text", text: " keep the old column" });
		await act(async () => {
			await result.current.sendDirective();
		});
		expect(editor.replaceInputSegments.mock.calls).toEqual([]);
		expect(store.get(toastsAtom)).toMatchObject([
			{ variant: "error", title: 'errors.directMessageFailed {"worker":"api"}', message: "errors.notRunning" },
		]);
	});

	it("does not send an empty message to a worker", async () => {
		const { result } = renderHook(() => useSwarmComposer("runtime-1"));
		draft(apiToken, { kind: "text", text: "   " });
		let routed = false;
		await act(async () => {
			routed = await result.current.sendDirective();
		});
		expect(routed).toBe(true);
		expect(directMessage.mock.calls).toEqual([]);
		expect(store.get(toastsAtom)).toHaveLength(1);
	});
});
