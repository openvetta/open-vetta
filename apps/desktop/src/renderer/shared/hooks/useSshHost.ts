import type { SshConnectionStatus, SshHost } from "@vetta/ssh-transport";
import { useEffect, useState } from "react";

/**
 * 把远程项目路径里的 hostId 换成用户给这台主机起的名字。
 *
 * 路径里存的是 hostId（一个 UUID），因为主机改名不该让已有项目失效；但 UUID 对用户没有
 * 任何意义，界面上必须换回名字。查表只能问主进程，所以这里做成 hook 而不是纯函数。
 *
 * 主机可能被改名或删除，且都不经过当前页面，故订阅变更事件；查不到时返回 undefined，
 * 由调用方决定退回什么——绝不拿 hostId 顶替，那等于把一串 UUID 摆到用户面前。
 */
export function useSshHost(hostId: string | null | undefined): SshHost | undefined {
	const { hosts } = useSshHosts(Boolean(hostId));
	return hostId ? hosts.find((host) => host.id === hostId) : undefined;
}

/**
 * 已登记的 SSH 主机列表，随变更事件刷新。
 *
 * `loaded` 与列表分开给：「还没问到」和「问到了、确实没有」在孤儿项目判定上是两回事，
 * 前者当成后者会让每个远程项目在打开的一瞬间都闪一下「主机已不在」。
 */
export function useSshHosts(enabled = true): { hosts: readonly SshHost[]; loaded: boolean } {
	const [state, setState] = useState<{ hosts: readonly SshHost[]; loaded: boolean }>({ hosts: [], loaded: false });

	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		const refresh = async (): Promise<void> => {
			const next = await window.vetta.ssh.listHosts();
			if (!cancelled) setState({ hosts: next, loaded: true });
		};
		void refresh();
		const offHosts = window.vetta.ssh.onHostsChanged(() => void refresh());
		return () => {
			cancelled = true;
			offHosts();
		};
	}, [enabled]);

	return state;
}

/** 主机的连接状态，随后台连接变化刷新；没有 hostId 或还没问到时为 null。只读状态，不会主动去连。 */
export function useSshHostStatus(hostId: string | null | undefined): SshConnectionStatus | null {
	const [state, setState] = useState<{ hostId: string; status: SshConnectionStatus } | null>(null);

	useEffect(() => {
		if (!hostId) return;
		let settled = false;
		const off = window.vetta.ssh.onHostStatusChanged((event) => {
			if (event.hostId !== hostId) return;
			settled = true;
			setState(event);
		});
		void window.vetta.ssh.getHostStatus(hostId).then((status) => {
			// 查询期间已收到更新的广播时，以广播为准。
			if (!settled) setState({ hostId, status });
		});
		return () => {
			settled = true;
			off();
		};
	}, [hostId]);

	return state && state.hostId === hostId ? state.status : null;
}
