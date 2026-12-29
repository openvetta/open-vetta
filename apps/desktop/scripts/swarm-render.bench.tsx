/** 蜂巢模式的渲染压测页，由 swarm-render.bench.mjs 构建并驱动；数据全部是合成的。 */
import { ActivityPanel } from "@domains/activity-panel/components/ActivityPanel";
import { SessionConversation } from "@domains/conversation/session-conversation/SessionConversation";
import { bindConversationFeed, dispatchConversationFeed } from "@domains/conversation/services/conversation-feed-store";
import { PluginMarkdownProvider } from "@domains/plugins/components/PluginMarkdownProvider";
import { modelPost, swarmMember, swarmView, systemPost } from "@domains/swarm/swarm-fixtures.test-support";
import { swarmPanelModeAtom } from "@domains/swarm/swarm-hooks";
import { createConversationAgentMessage, createConversationUserMessage } from "@shared/conversation";
import { ensureI18nReady, i18n, initI18n } from "@shared/i18n";
import { installLiveAnimations } from "@shared/lib/live-animations";
import {
	activeSessionAtom,
	activityPanelOpenAtom,
	activityPanelTabByProjectAtom,
	type ChatConversationItem,
	todoItemsBySessionAtom,
} from "@shared/store/atoms";
import { createSwarmPublisher } from "@shared/store/swarm-atoms";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import type { CodingAgentSwarmView } from "@vetta/coding-agent/session-extensions";
import type { Post } from "@vetta/runtime-swarm";
import type { SwarmPanelMode } from "@vetta-org/theme-ui/swarm";
import { getDefaultStore } from "jotai";
import { Profiler, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import "../src/renderer/styles.css";

const CWD = "/project";
const RUNTIME = "runtime-1";
export const SESSION = "/history/swarm.jsonl";
const WORKERS = 8;
export const WORKSPACE = { id: CWD, cwd: CWD, runtimeIds: [RUNTIME] };
const TABS = ["todo", "swarm"] as const;
const store = getDefaultStore();

const PROSE =
	"已经核对 `src/net/client.ts` 与 `src/net/retry.ts`：重试只覆盖**幂等请求**，超时由外层取消。The remaining work is limited to the tests, see [the notes](https://example.com/notes).\n\n";
const LIST = "- 新增 `readBoardPage` 的分页读取\n- 修正 `lastPostSeq` 的边界\n- 补上三条回归用例\n\n";
const CODE = "```ts\nexport function next(seq: number, posts: readonly Post[]): Post | undefined {\n\treturn posts.find((post) => post.seq > seq);\n}\n```\n\n";
const TABLE = "| 文件 | 改动 | 结果 |\n| --- | --- | --- |\n| `a.ts` | 分页 | 通过 |\n| `b.ts` | 重试 | 通过 |\n\n";

const NAMES = ["api", "ui", "docs", "tests", "store", "review", "perf", "i18n"];
const postText = (index: number) => PROSE + LIST + (index % 3 === 0 ? CODE : "") + (index % 4 === 0 ? TABLE + PROSE : "");

function post(seq: number): Post {
	if (seq % 7 === 0) {
		return systemPost(seq, {
			kind: "landed",
			member: NAMES[seq % WORKERS],
			files: ["a.ts", "b.ts"],
			verified: true,
			verdictOutdated: false,
		});
	}
	const worker = NAMES[seq % WORKERS] as string;
	return seq % 2 === 0
		? modelPost(seq, "coordinator", [worker], "inform", postText(seq))
		: modelPost(seq, worker, ["coordinator"], "inform", postText(seq));
}

/** 与内核一致：每次推送都是整份全新的视图。 */
function view(tick: number, lastPostSeq: number, working = true): CodingAgentSwarmView {
	return structuredClone(
		swarmView({
			goal: "把会话存储迁移到新的分页接口，并保持旧会话可读",
			coordinator: { kind: "idle" },
			tasks: Array.from({ length: 10 }, (_, index) => ({
				id: index + 1,
				title: `迁移第 ${index + 1} 个读取入口并补上测试`,
				worker: NAMES[index % WORKERS],
				status: index < 3 ? "done" : "in_progress",
			})) as unknown as CodingAgentSwarmView["tasks"],
			members: NAMES.map((name, index) =>
				swarmMember(name, {
					colorIndex: index,
					hiveSlot: index,
					title: `迁移 ${name}`,
					state: working ? { kind: "working", retry: null } : { kind: "idle" },
					costTotal: 0.1 + (index === tick % WORKERS ? tick : tick - 1) * 0.001,
					todoProgress: { done: tick % 5, total: 5 },
				}),
			),
			costTotal: 1 + tick * 0.001,
			lastPostSeq,
			landings: Array.from({ length: 8 }, (_, index) => ({
				kind: "landed",
				id: `l${index}`,
				rev: index,
				member: NAMES[index % WORKERS],
				files: ["src/a.ts", "src/b.ts", "src/c.ts"],
				verified: true,
				verdictOutdated: false,
				at: index,
				status: "applied",
			})) as unknown as CodingAgentSwarmView["landings"],
		}),
	);
}

function turn(index: number): ChatConversationItem[] {
	return [
		createConversationUserMessage({ id: `u${index}`, entryId: `u${index}`, text: `继续处理第 ${index} 步` }),
		createConversationAgentMessage({
			id: `a${index}`,
			entryId: `a${index}`,
			turnId: `t${index}`,
			phase: "completed",
			blocks: [
				...Array.from({ length: 6 }, (_, call) => ({
					type: "tool_call" as const,
					toolCallId: `c${index}-${call}`,
					toolName: call % 2 ? "bash" : "read",
					args: call % 2 ? { command: "bun run test" } : { path: `src/file-${call}.ts` },
					status: "success" as const,
					result: "ok\n".repeat(40),
				})),
				{ type: "text" as const, id: `x${index}`, text: PROSE + LIST + CODE + TABLE + PROSE },
			],
		}),
	];
}

const publish = createSwarmPublisher(store, { readBoardPage: async () => ({ posts: [], hasMore: false }) });
const commits: number[] = [];
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
let tick = 0;
let seq = 30;

export function setTab(tab: string): void {
	store.set(activityPanelTabByProjectAtom, new Map([[CWD, tab]]) as never);
}
export const setMode = (mode: SwarmPanelMode): void => store.set(swarmPanelModeAtom, mode);

export function pushView(working = true): void {
	tick++;
	publish(RUNTIME, { kind: "view", view: view(tick, seq, working) });
}
export function pushPost(): void {
	seq++;
	publish(RUNTIME, { kind: "posts", posts: [post(seq)] });
	pushView();
}

function Page() {
	return (
		<I18nextProvider i18n={i18n}>
			<PluginMarkdownProvider>
				<div className="flex h-screen w-screen bg-background text-foreground">
					<main className="flex min-w-0 flex-1 flex-col">
						<Profiler id="conversation" onRender={(_id, _phase, duration) => commits.push(duration)}>
							<SessionConversation sessionId={SESSION} workspace={WORKSPACE} />
						</Profiler>
					</main>
					<Profiler id="panel" onRender={(_id, _phase, duration) => commits.push(duration)}>
						<ActivityPanel workspace={WORKSPACE} enablePluginTabs={false} enabledBuiltinTabs={TABS} />
					</Profiler>
				</div>
			</PluginMarkdownProvider>
		</I18nextProvider>
	);
}

export async function mount({ swarm }: { swarm: boolean }, component: () => ReactNode = Page): Promise<void> {
	document.documentElement.dataset.platform = "mac";
	await ensureI18nReady();
	initI18n();
	installLiveAnimations();
	store.set(activityPanelOpenAtom, true);
	store.set(todoItemsBySessionAtom, new Map([[RUNTIME, [{ id: "1", content: "todo", status: "pending" }]]]) as never);
	setTab(swarm ? "swarm" : "todo");
	bindConversationFeed(RUNTIME, store);
	store.set(activeSessionAtom, { cwd: CWD, sessionPath: SESSION, runtimeId: RUNTIME } as never);
	const items = Array.from({ length: 40 }, (_, index) => turn(index)).flat();
	dispatchConversationFeed({ type: "feed.attached", runtimeId: RUNTIME, items, revision: 1 }, store);
	if (swarm) {
		pushView();
		publish(RUNTIME, { kind: "posts", posts: Array.from({ length: seq }, (_, index) => post(index + 1)) });
	}
	const host = document.createElement("div");
	document.body.append(host);
	const router = createRouter({
		routeTree: createRootRoute({ component }),
		history: createMemoryHistory(),
	});
	createRoot(host).render(<RouterProvider router={router} />);
	await wait(2500);
	if (!document.querySelector("[data-message-viewport]")) throw new Error("conversation did not render");
	if (swarm && !document.querySelector("[data-swarm-panel]")) throw new Error("swarm panel did not render");
}

/** 跑一段固定时长的场景：可选滚动会话、可选按间隔推送视图与留言。 */
export async function run(options: { ms: number; scroll: boolean; viewEvery?: number; postEvery?: number }) {
	const scroller = document.querySelector<HTMLElement>("[data-virtuoso-scroller]");
	if (!scroller) throw new Error("no scroller");
	commits.length = 0;
	const timers = [
		options.viewEvery ? setInterval(() => pushView(), options.viewEvery) : 0,
		options.postEvery ? setInterval(() => pushPost(), options.postEvery) : 0,
	];
	const gaps: number[] = [];
	const start = performance.now();
	let last = start;
	if (options.scroll) {
		// 停在底部时会话会跟随底部；像用户一样先往上滚一下，解除跟随。
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
		let direction = -1;
		let travelled = 0;
		while (last - start < options.ms) {
			const now = await frame();
			gaps.push(now - last);
			last = now;
			// 在靠近底部的 6000px 里来回滚，蜂群卡片会反复进出视口。
			const max = scroller.scrollHeight - scroller.clientHeight;
			if (scroller.scrollTop <= max - 6000) direction = 1;
			else if (scroller.scrollTop >= max - 1) direction = -1;
			const from = scroller.scrollTop;
			scroller.scrollTop += direction * 60;
			travelled += Math.abs(scroller.scrollTop - from);
		}
		if (travelled < 3000) throw new Error(`conversation barely scrolled: ${travelled}px`);
	} else await wait(options.ms);
	for (const timer of timers) clearInterval(timer);
	gaps.sort((a, b) => a - b);
	return {
		p95: gaps[Math.floor(gaps.length * 0.95)] ?? 0,
		max: gaps.at(-1) ?? 0,
		commits: commits.length,
		commitMs: commits.reduce((sum, value) => sum + value, 0),
	};
}

/** 点一下到新内容画出来的时间：两帧之后记时。 */
export async function interact(kind: "mode" | "tab", from: string, to: string): Promise<number> {
	const set = kind === "mode" ? (setMode as (value: string) => void) : setTab;
	set(from);
	await wait(400);
	const start = performance.now();
	set(to);
	await frame();
	await new Promise<void>((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => resolve();
		requestAnimationFrame(() => channel.port2.postMessage(0));
	});
	const elapsed = performance.now() - start;
	await wait(200);
	return elapsed;
}
