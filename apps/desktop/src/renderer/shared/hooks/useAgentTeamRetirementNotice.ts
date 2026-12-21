import { useEffect } from "react";
import { i18n } from "../i18n";
import { showToast } from "../store/toast-atoms";

/**
 * Tells the user once what happened to their Agent Team data after the upgrade (ADR-0184): how many Teams
 * became skills, how many Team conversations became ordinary ones, and where the originals went. The main
 * process hands the notice out only once, so a reload or a second window stays quiet. The same goes for agent
 * profiles (ADR-0186): how many of the user's profiles became skills and how many scheduled tasks now use them.
 */
export function useAgentTeamRetirementNotice(): void {
	useEffect(() => {
		let disposed = false;
		void window.vetta.agentTeamRetirement
			.takeNotice()
			.then((notice) => {
				if (disposed || !notice) return;
				showToast({
					variant: "info",
					title: i18n.t("swarm:teamRetirement.title"),
					message: i18n.t("swarm:teamRetirement.message", {
						teams: notice.convertedTeams,
						conversations: notice.convertedConversations,
					}),
					durationMs: 0,
					action: {
						label: i18n.t("swarm:teamRetirement.showArchive"),
						onClick: () => void window.vetta.shell.showItemInFolder(notice.archivePath),
					},
				});
			})
			.catch(() => {
				// The notice is informational; failing to read it must not disturb startup.
			});
		void window.vetta.agentTeamRetirement
			.takeProfileNotice()
			.then((notice) => {
				if (disposed || !notice) return;
				showToast({
					variant: "info",
					title: i18n.t("swarm:profileRetirement.title"),
					message: i18n.t("swarm:profileRetirement.message", {
						profiles: notice.convertedProfiles,
						tasks: notice.rewrittenTasks,
					}),
					durationMs: 0,
					action: {
						label: i18n.t("swarm:profileRetirement.showArchive"),
						onClick: () => void window.vetta.shell.showItemInFolder(notice.archivePath),
					},
				});
			})
			.catch(() => {
				// Informational, like the Team notice.
			});
		return () => {
			disposed = true;
		};
	}, []);
}
