import { useSshHost } from "@shared/hooks/useSshHost";
import { parseProjectLocation } from "@vetta/ssh-transport/project-uri";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

export interface RemoteSessionHost {
	/** 主机名；还没查到或主机已被删除时退回「远程」，不把 hostId 那串 UUID 摆给用户看。 */
	readonly label: string;
	/** 悬停提示：名字可以重复也可以改，连接目标才没有歧义，所以两者连同远端路径都写上。 */
	readonly origin: string;
}

/** 运行目录在远程（SSH）主机上时给出主机信息，本地目录为 null。 */
export function useRemoteSessionHost(cwd: string | null | undefined): RemoteSessionHost | null {
	const { t } = useTranslation("chat");
	const location = useMemo(() => {
		const parsed = cwd ? parseProjectLocation(cwd) : null;
		return parsed?.kind === "ssh" ? parsed : null;
	}, [cwd]);
	const host = useSshHost(location?.hostId);
	return useMemo(() => {
		if (!location) return null;
		const label = host?.label ?? t("chatView.remoteBadge");
		return { label, origin: `${host ? `${host.label} (${host.target})` : label}:${location.remotePath}` };
	}, [host, location, t]);
}

/** 独立模式会话标签的悬停提示：会话全名，远程项目再加一行主机与路径。窄屏收起项目名时也能靠它确认是哪台机器。 */
export function useSessionTabTitle(title: string, cwd: string | null): string {
	const remoteHost = useRemoteSessionHost(cwd);
	return remoteHost ? `${title}\n${remoteHost.origin}` : title;
}
