import { atom } from "jotai";

/**
 * 后台正在 streaming 的 session 集合（key 为 sessionPath）。
 * 由 main 进程通过 vetta:session:running-changed 事件 + 启动时 list-running snapshot 维护。
 * 只算会话自己的回合；列表上的运行标记用下面的 `busySessionPathsAtom`。
 */
export const runningSessionPathsAtom = atom<Set<string>>(new Set<string>());

/** 工蜂还在干活的会话（key 为 sessionPath），主进程在变化时推送整份。蜂后此时可能空闲。 */
export const swarmWorkingSessionPathsAtom = atom<Set<string>>(new Set<string>());

/**
 * 「在忙」的会话：自己的回合在跑，或工蜂在干活。会话列表、项目与工作空间的运行标记读这一份。
 *
 * 输入栏、停止按钮这类只关心会话自己回合的地方读 `runningSessionPathsAtom`：蜂后空闲时用户
 * 照样可以发消息。
 */
export const busySessionPathsAtom = atom<Set<string>>((get) => {
	const running = get(runningSessionPathsAtom);
	const swarms = get(swarmWorkingSessionPathsAtom);
	return swarms.size === 0 ? running : new Set([...running, ...swarms]);
});
