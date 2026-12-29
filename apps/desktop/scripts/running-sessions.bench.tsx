/** 多会话运行时的占用压测页，由 running-sessions.bench.mjs 构建并驱动；会话沿用蜂巢压测的合成数据。 */
import { SessionConversation } from "@domains/conversation/session-conversation/SessionConversation";
import { dispatchConversationFeed } from "@domains/conversation/services/conversation-feed-store";
import { PluginMarkdownProvider } from "@domains/plugins/components/PluginMarkdownProvider";
import { i18n } from "@shared/i18n";
import { activeSessionStreamingAtom } from "@shared/store/atoms";
import { AppFrame, MainContentFrame, SidebarDock } from "@vetta-org/theme-ui/layout";
import { SidebarPanel } from "@vetta-org/theme-ui/sidebar";
import { SessionStatusIcon } from "@vetta-org/theme-ui/sidebar/SessionStatusIcon";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { I18nextProvider } from "react-i18next";
import { mount as mountBase, SESSION, WORKSPACE } from "./swarm-render.bench.tsx";

const store = getDefaultStore();
const runningAtom = atom(0);
const ROWS = Array.from({ length: 24 }, (_, index) => `整理第 ${index + 1} 个会话的读取入口`);
const RUNTIME = "runtime-1";

function Page() {
	const running = useAtomValue(runningAtom);
	return (
		<I18nextProvider i18n={i18n}>
			<PluginMarkdownProvider>
				<AppFrame className="app-frame text-foreground">
					<SidebarDock className="sidebar-dock" visible width={260}>
						<SidebarPanel width={260} onResize={() => {}} onResizeEnd={() => {}}>
							<div className="min-h-0 flex-1 p-2">
								{ROWS.map((row, index) => (
									<div key={row} className="flex h-8 items-center gap-2 px-2 text-[13px]">
										<SessionStatusIcon active={false} running={index < running} scheduled={false} />
										<span className="min-w-0 flex-1 truncate">{row}</span>
									</div>
								))}
							</div>
						</SidebarPanel>
					</SidebarDock>
					<MainContentFrame className="app-main-frame" headerOverlay header={<div className="h-11" />}>
						<SessionConversation sessionId={SESSION} workspace={WORKSPACE} />
					</MainContentFrame>
				</AppFrame>
			</PluginMarkdownProvider>
		</I18nextProvider>
	);
}

export const mount = (options: { swarm: boolean }): Promise<void> => mountBase(options, Page);
export const setRunning = (count: number): void => store.set(runningAtom, count);

let turn = 0;
let timer = 0;
let finish = (): void => {};
/** 当前会话按每秒约 80 字输出一段回复，与真实控制器一样每 100ms 合并一次。 */
export function startStream(): void {
	turn += 1;
	const turnId = `live-${turn}`;
	const partial = { role: "assistant", content: [], stopReason: "stop", timestamp: 0 };
	let sequence = 0;
	const send = (event: object): void => {
		sequence += 1;
		const base = { schemaVersion: 1, sessionId: RUNTIME, eventId: `${turnId}-${sequence}`, timestamp: Date.now(), turnId };
		dispatchConversationFeed(
			{ type: "runtime.events", runtimeId: RUNTIME, events: [{ ...base, source: "agent", modelCallIndex: 0, partial, ...event }] } as never,
			store,
		);
	};
	store.set(activeSessionStreamingAtom, true);
	send({ channel: "runtime", source: "runtime-core", type: "conversation.turn.started" });
	finish = () => send({ channel: "runtime", source: "runtime-core", type: "conversation.turn.completed", stopReason: "stop" });
	timer = window.setInterval(() => {
		send({ channel: "assistant", type: "text_delta", contentIndex: 0, delta: "继续核对读取入口，" });
	}, 100);
}
export function stopStream(): void {
	window.clearInterval(timer);
	finish();
	store.set(activeSessionStreamingAtom, false);
}
