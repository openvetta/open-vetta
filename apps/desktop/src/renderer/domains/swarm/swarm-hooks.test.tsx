// @vitest-environment jsdom
import { applySwarmPosts, applySwarmView, EMPTY_SWARM_SESSION, swarmSessionAtom } from "@shared/store/swarm-atoms";
import { act, renderHook } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { modelPost, swarmMember, swarmView } from "./swarm-fixtures.test-support";
import { useSwarmTabState, useSwarmViewModel, useWhileLive } from "./swarm-hooks";

const working = (name: string, costTotal = 0) => swarmMember(name, { state: { kind: "working" } as never, costTotal });

describe("swarm updates", () => {
	it("keeps the session state when a push repeats what is known", () => {
		const state = applySwarmView(EMPTY_SWARM_SESSION, swarmView({ members: [working("a"), working("b")] }));
		expect(applySwarmView(state, structuredClone(state.view))).toBe(state);
	});

	it("replaces only the worker that moved, for the view and for what is drawn", () => {
		const first = applySwarmPosts(
			applySwarmView(EMPTY_SWARM_SESSION, swarmView({ members: [working("a"), working("b")] })),
			[modelPost(1, "a", ["coordinator"], "inform", "done")],
		);
		const { result, rerender } = renderHook(({ state }) => useSwarmViewModel(state), {
			initialProps: { state: first },
		});
		const before = result.current;
		const second = applySwarmView(first, swarmView({ members: [working("a"), working("b", 2)] }));
		expect(second.view?.members[0]).toBe(first.view?.members[0]);
		rerender({ state: second });
		expect(result.current).not.toBe(before);
		expect(result.current?.workers[0]).toBe(before?.workers[0]);
		expect(result.current?.workers[1]?.costUsd).toBe(2);
		expect(result.current?.posts).toBe(before?.posts);
	});

	it("re-renders the tab only when the number of busy workers changes", () => {
		const store = createStore();
		const session = swarmSessionAtom("tab-state");
		const push = (view: ReturnType<typeof swarmView>) =>
			act(() => store.set(session, (state) => applySwarmView(state, view)));
		push(swarmView({ members: [working("a")] }));
		const ids = ["tab-state"];
		let renders = 0;
		const { result } = renderHook(
			() => {
				renders += 1;
				return useSwarmTabState(ids);
			},
			{ wrapper: ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider> },
		);
		const mounted = renders;
		push(swarmView({ members: [working("a", 1)] }));
		act(() => store.set(session, (state) => applySwarmPosts(state, [modelPost(1, "a", ["coordinator"], "inform", "done")])));
		expect(renders).toBe(mounted);
		push(swarmView({ members: [working("a", 1), working("b")] }));
		expect(result.current).toEqual({ busy: 2 });
	});

	it("holds a hidden view still and catches up when shown", () => {
		const { result, rerender } = renderHook(({ value, live }) => useWhileLive(value, live), {
			initialProps: { value: 1, live: true },
		});
		rerender({ value: 2, live: true });
		rerender({ value: 3, live: false });
		expect(result.current).toBe(2);
		rerender({ value: 3, live: true });
		expect(result.current).toBe(3);
	});
});
