import { useRemoteSessionHost } from "@shared/hooks/useRemoteSessionHost";
import { useSshHostStatus } from "@shared/hooks/useSshHost";
import { useNavigate } from "@tanstack/react-router";
import type { SshConnectionStatus } from "@vetta/ssh-transport";
import type { ProjectDetailRemoteHost } from "@vetta-org/theme-ui/project";
import { useTranslation } from "react-i18next";

const STATUS = {
	connected: { tone: "connected", key: "detail.remote.connected" },
	connecting: { tone: "connecting", key: "detail.remote.connecting" },
	unverifiable: { tone: "unreachable", key: "detail.remote.unreachable" },
	disconnected: { tone: "idle", key: "detail.remote.disconnected" },
} as const satisfies Record<SshConnectionStatus, unknown>;

/** 项目详情页标题下的主机信息；本地项目为 null。 */
export function useProjectRemoteHost(cwd: string): (ProjectDetailRemoteHost & { readonly remotePath: string }) | null {
	const { t } = useTranslation("project");
	const navigate = useNavigate();
	const host = useRemoteSessionHost(cwd);
	const status = useSshHostStatus(host?.hostId);
	if (!host) return null;
	return {
		label: host.label,
		target: host.target === host.label ? null : host.target,
		status: status ? { tone: STATUS[status].tone, label: t(STATUS[status].key) } : null,
		remotePath: host.remotePath,
		openTitle: t("detail.remote.openSettings"),
		onOpen: () => void navigate({ to: "/settings/$tab", params: { tab: "sshHosts" }, search: {} }),
	};
}
