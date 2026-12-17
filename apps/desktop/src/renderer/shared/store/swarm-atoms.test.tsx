// @vitest-environment jsdom
import {
	autoReply,
	modelPost,
	swarmMember,
	swarmPostsEvent,
	swarmView,
	swarmViewEvent,
} from "@domains/swarm/swarm-fixtures.test-support";
import type { BoardQuery, Post } from "@vetta/runtime-swarm";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { SwarmBoardPage } from "@/shared/swarm-ipc";
import { useSessionStateEvents } from "../../domains/conversation/hooks/useSessionStateEvents";
import { createSwarmPublisher, swarmSessionAtom, useSwarmSession } from "./swarm-atoms";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

/** Frames run only when the test says so. */
function manualFrames() {
	const queue: (() => void)[] = [];
	return {
		schedule: (flush: () => void) => queue.push(flush),
		run: () => {
			for (const flush of queue.splice(0)) flush();
		},
	};
}

/** A board of `count` posts that answers pages the way the kernel does. */
function board(count: number) {
	const posts = Array.from({ length: count }, (_, index) =>
		modelPost(index + 1, "coordinator", ["api"], "inform", `post ${index + 1}`),
	);
	const queries: BoardQuery[] = [];
	const readBoardPage = vi.fn(async (_sessionId: string, query: BoardQuery): Promise<SwarmBoardPage> => {
		queries.push(query);
		const after = posts.filter((post) => post.seq > (query.afterSeq ?? 0));
		const limit = query.limit ?? 20;
		return { posts: after.slice(0, limit), hasMore: after.length > limit };
	});
	return { posts, queries, readBoardPage };
}

const seqs = (posts: readonly Post[]) => posts.map((post) => post.seq);

describe("swarm atoms", () => {
	it("applies a frame's updates together and only notifies the session they belong to", () => {
		const store = createStore();
		const frames = manualFrames();
		const publish = createSwarmPublisher(store, { readBoardPage: board(0).readBoardPage, schedule: frames.schedule });
		const other = vi.fn();
		store.sub(swarmSessionAtom("other"), other);
		const mine = vi.fn();
		store.sub(swarmSessionAtom("mine"), mine);

		publish("mine", { kind: "view", view: swarmView({ lastPostSeq: 2 }) });
		publish("mine", { kind: "posts", posts: [modelPost(1, "coordinator", ["api"], "question", "a")] });
		publish("mine", { kind: "posts", posts: [modelPost(2, "api", ["coordinator"], "inform", "b")] });
		expect(mine).not.toHaveBeenCalled();
		frames.run();

		expect(mine).toHaveBeenCalledTimes(1);
		expect(other).not.toHaveBeenCalled();
		expect(seqs(store.get(swarmSessionAtom("mine")).posts)).toEqual([1, 2]);
	});

	it("appends posts in order, skips repeats, and clears everything when the swarm ends", () => {
		const store = createStore();
		const frames = manualFrames();
		const publish = createSwarmPublisher(store, { readBoardPage: board(0).readBoardPage, schedule: frames.schedule });
		publish("s", { kind: "view", view: swarmView({ lastPostSeq: 3 }) });
		publish("s", { kind: "posts", posts: [modelPost(1, "coordinator", ["api"], "inform", "a")] });
		publish("s", {
			kind: "posts",
			posts: [modelPost(3, "api", ["coordinator"], "inform", "c"), modelPost(2, "api", ["all"], "inform", "b")],
		});
		publish("s", { kind: "posts", posts: [modelPost(2, "api", ["all"], "inform", "b again")] });
		frames.run();
		const state = store.get(swarmSessionAtom("s"));
		expect(seqs(state.posts)).toEqual([1, 2, 3]);
		expect(state.posts[1]).toMatchObject({ text: "b" });

		publish("s", { kind: "view", view: null });
		frames.run();
		expect(store.get(swarmSessionAtom("s"))).toEqual({ view: null, posts: [], callouts: [] });
	});

	it("reads the board page by page when it subscribes after the swarm already posted", async () => {
		const store = createStore();
		const frames = manualFrames();
		const remote = board(230);
		const publish = createSwarmPublisher(store, { readBoardPage: remote.readBoardPage, schedule: frames.schedule });
		publish("s", { kind: "view", view: swarmView({ lastPostSeq: 230 }) });
		frames.run();

		await waitFor(() => expect(store.get(swarmSessionAtom("s")).posts).toHaveLength(230));
		expect(remote.queries).toEqual([
			{ afterSeq: 0, limit: 100 },
			{ afterSeq: 100, limit: 100 },
			{ afterSeq: 200, limit: 100 },
		]);
		expect(seqs(store.get(swarmSessionAtom("s")).posts).slice(-2)).toEqual([229, 230]);
	});

	it("rereads from the last post it has when an increment skips a number", async () => {
		const store = createStore();
		const frames = manualFrames();
		const remote = board(5);
		const publish = createSwarmPublisher(store, { readBoardPage: remote.readBoardPage, schedule: frames.schedule });
		publish("s", { kind: "view", view: swarmView({ lastPostSeq: 2 }) });
		publish("s", { kind: "posts", posts: remote.posts.slice(0, 2) });
		frames.run();
		expect(remote.readBoardPage).not.toHaveBeenCalled();

		// Post 3 never arrived; 4 and 5 did, and the view says the board is at 5.
		publish("s", { kind: "view", view: swarmView({ lastPostSeq: 5 }) });
		publish("s", { kind: "posts", posts: remote.posts.slice(3, 5) });
		frames.run();

		await waitFor(() => expect(seqs(store.get(swarmSessionAtom("s")).posts)).toEqual([1, 2, 3, 4, 5]));
		expect(remote.queries).toEqual([{ afterSeq: 2, limit: 100 }]);
	});

	it("starts a new swarm from an empty board", () => {
		const store = createStore();
		const frames = manualFrames();
		const publish = createSwarmPublisher(store, { readBoardPage: board(0).readBoardPage, schedule: frames.schedule });
		publish("s", { kind: "view", view: swarmView({ swarmId: "first", lastPostSeq: 1 }) });
		publish("s", { kind: "posts", posts: [modelPost(1, "coordinator", ["api"], "inform", "old")] });
		publish("s", { kind: "view", view: swarmView({ swarmId: "second", lastPostSeq: 0 }) });
		frames.run();
		expect(store.get(swarmSessionAtom("s")).posts).toEqual([]);
	});

	it("keeps a call-out until its target starts on it", () => {
		const store = createStore();
		const frames = manualFrames();
		const publish = createSwarmPublisher(store, { readBoardPage: board(0).readBoardPage, schedule: frames.schedule });
		const idle = swarmView({
			lastPostSeq: 1,
			members: [swarmMember("api"), swarmMember("ui", { state: { kind: "working", retry: null } })],
		});
		publish("s", { kind: "view", view: idle });
		publish("s", { kind: "posts", posts: [modelPost(1, "coordinator", ["api", "ui"], "question", "status?")] });
		frames.run();
		const callouts = () => store.get(swarmSessionAtom("s")).callouts.map((callout) => callout.to);
		expect(callouts()).toEqual(["api", "ui"]);

		// api starts working: it has picked the question up. ui was busy and is still in the same turn.
		publish("s", {
			kind: "view",
			view: swarmView({
				lastPostSeq: 1,
				members: [
					swarmMember("api", { state: { kind: "working", retry: null } }),
					swarmMember("ui", { state: { kind: "working", retry: null } }),
				],
			}),
		});
		frames.run();
		expect(callouts()).toEqual(["ui"]);

		// ui answers on the board: it has started on it.
		publish("s", { kind: "view", view: swarmView({ ...idle, lastPostSeq: 2 }) });
		publish("s", { kind: "posts", posts: [autoReply(2, "ui", ["coordinator"], "fine")] });
		frames.run();
		expect(callouts()).toEqual([]);
	});

	it("reaches the session's swarm from the session events the renderer receives", async () => {
		const store = createStore();
		const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>;
		const events = renderHook(
			() => useSessionStateEvents({ activeSessionRef: { current: null }, syncDurableHistory: () => undefined }),
			{ wrapper },
		);
		const swarm = renderHook(() => useSwarmSession("runtime-1"), { wrapper });
		const other = renderHook(() => useSwarmSession("runtime-2"), { wrapper });

		act(() => {
			events.result.current("runtime-1", swarmViewEvent("runtime-1", swarmView({ lastPostSeq: 1 })));
			events.result.current(
				"runtime-1",
				swarmPostsEvent("runtime-1", [modelPost(1, "coordinator", ["api"], "question", "go")]),
			);
		});
		await waitFor(() => expect(swarm.result.current.posts).toHaveLength(1));
		expect(swarm.result.current.view?.swarmId).toBe("swarm-1");
		expect(other.result.current.view).toBeNull();

		act(() => events.result.current("runtime-1", swarmViewEvent("runtime-1", null)));
		await waitFor(() => expect(swarm.result.current.view).toBeNull());
		expect(swarm.result.current.posts).toEqual([]);
	});
});
