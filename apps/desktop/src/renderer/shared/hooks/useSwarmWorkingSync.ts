import { swarmWorkingSessionPathsAtom } from "@shared/store/running-sessions-atoms";
import { useSetAtom } from "jotai";
import { useEffect } from "react";

/** 同步「工蜂还在干活的会话」；与 `useRunningSessionsSync` 一样必须挂在始终存活的根级组件上。 */
export function useSwarmWorkingSync(): void {
	const setPaths = useSetAtom(swarmWorkingSessionPathsAtom);
	useEffect(() => {
		// 推送的是整份列表：订阅之后收到过推送，就不再用更早发出的快照覆盖它。
		let settled = false;
		const unsubscribe = window.vetta.session.onSwarmWorkingChanged((paths) => {
			settled = true;
			setPaths(new Set(paths));
		});
		void window.vetta.session
			.listSwarmWorking()
			.then((paths) => {
				if (!settled) setPaths(new Set(paths));
			})
			.catch((error: unknown) => console.warn("[swarm-working] snapshot failed", error));
		return () => {
			settled = true;
			unsubscribe();
		};
	}, [setPaths]);
}
