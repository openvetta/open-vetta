// @vitest-environment jsdom
import { activeSessionAtom, openSessionFnRef, sessionExecutionModeAtom } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { expect, it } from "vitest";
import { pluginHostBridge } from "./plugin-host-bridge";

it("creates a session in the background without touching the open conversation", async () => {
	const store = getDefaultStore();
	const open = { cwd: "/main", sessionPath: "/s/main", runtimeId: "rt:main" };
	store.set(activeSessionAtom, open);
	const requests: unknown[] = [];
	let switched = false;
	openSessionFnRef.current = async () => {
		switched = true;
	};
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			session: {
				create: async (...args: unknown[]) => {
					requests.push(args);
					return { sessionId: "rt:new", sessionPath: "/s/new", cwd: "/work" };
				},
			},
		},
	});

	const created = await pluginHostBridge.conversation.createSession(" /work ", { activate: false });

	expect(created).toEqual({ id: "rt:new", cwd: "/work", sessionPath: "/s/new", model: null, isStreaming: false });
	expect(requests).toEqual([[{ cwd: "/work", executionMode: store.get(sessionExecutionModeAtom) }, "conversation"]]);
	expect(store.get(activeSessionAtom)).toEqual(open);
	expect(switched).toBe(false);
});
