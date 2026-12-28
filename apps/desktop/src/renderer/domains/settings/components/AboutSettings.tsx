import { LAUNCH_TIPS, openLaunchTipsReplay, selectLatestLaunchTips } from "@domains/launch-tips";
import { openSetupWizard } from "@domains/setup-wizard";
import { openVettaGithub } from "@shared/github";
import { useAppIcon } from "@shared/hooks/useAppIcon";
import { useUpdateCheckerModel } from "@shared/hooks/useUpdateCheckerModel";
import { UpdateCheckerAction } from "@vetta-org/theme-ui/overlays";
import { type AboutSettingsLink, AboutSettingsView } from "@vetta-org/theme-ui/settings";
import { useTranslation } from "react-i18next";
import { useAppIconPreview } from "../useAppIconPreview";
import { SETTINGS_SECTION } from "../registry";
import { recordSettingsUsage } from "./recordSettingsUsage";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { SquircleIcon } from "./SquircleIcon";

const VETTA_DISCORD_URL = "https://discord.gg/qGqkk22Vg9";
const VETTA_X_URL = "https://x.com/openvetta";
const VETTA_WEBSITE_URL = "https://www.openvetta.com";
const VETTA_CONTRIBUTORS_URL = "https://www.openvetta.com/contributors";
const VETTA_EMAIL = "support@openvetta.com";

/** carbon:logo-discord；图标集未安装，单个图标直接内联。 */
function DiscordLogo(): JSX.Element {
	return (
		<svg aria-hidden="true" viewBox="0 0 32 32" className="size-4" fill="currentColor">
			<path d="M25.7 7.1Q23 5.9 20 5.3h-.1c-.2.4-.5 1-.7 1.5c-2.2-.3-4.3-.3-6.4 0c-.2-.5-.5-1-.7-1.5H12q-3 .45-5.7 1.8C2.7 12.5 1.7 17.8 2.2 23v.1c2.4 1.8 4.7 2.8 7 3.5h.1c.5-.7 1-1.5 1.4-2.3v-.1c-.8-.3-1.5-.6-2.2-1c-.1 0-.1-.1 0-.1c.1-.1.3-.2.4-.3H9c4.6 2.1 9.5 2.1 14.1 0h.1c.1.1.3.2.4.3c.1 0 0 .1 0 .1c-.7.4-1.4.8-2.2 1c0 0-.1.1 0 .1c.4.8.9 1.6 1.4 2.3h.1c2.3-.7 4.6-1.8 7-3.5V23c.6-6-1-11.2-4.2-15.9M11.4 19.9c-1.4 0-2.5-1.3-2.5-2.8s1.1-2.8 2.5-2.8s2.5 1.3 2.5 2.8s-1.1 2.8-2.5 2.8m9.3 0c-1.4 0-2.5-1.3-2.5-2.8s1.1-2.8 2.5-2.8s2.5 1.3 2.5 2.8s-1.1 2.8-2.5 2.8" />
		</svg>
	);
}

function openExternal(url: string): () => void {
	return () => void window.vetta.shell.openExternal(url);
}

export function AboutSettings(): JSX.Element {
	const { t } = useTranslation("settings");
	const { iconId } = useAppIcon();
	const iconPreview = useAppIconPreview(iconId);
	const updates = useUpdateCheckerModel();
	useSettingsPageHeader({ title: t("tabAbout") });
	const launchTips = updates.currentVersion
		? selectLatestLaunchTips(LAUNCH_TIPS, updates.currentVersion)
		: undefined;

	const links: AboutSettingsLink[] = [
		{
			id: "website",
			icon: <span aria-hidden className="icon-[mdi--web] size-4" />,
			title: t("aboutWebsite"),
			actionLabel: t("aboutWebsiteAction"),
			onOpen: openExternal(VETTA_WEBSITE_URL),
		},
		{
			id: "github",
			icon: <span aria-hidden className="icon-[mdi--github] size-4" />,
			title: t("githubStar"),
			actionLabel: t("githubStarAction"),
			onOpen: openVettaGithub,
		},
		{
			id: "contributors",
			icon: <span aria-hidden className="icon-[mdi--account-group-outline] size-4" />,
			title: t("aboutContributors"),
			actionLabel: t("aboutContributorsAction"),
			onOpen: openExternal(VETTA_CONTRIBUTORS_URL),
		},
		{
			id: "discord",
			icon: <DiscordLogo />,
			title: t("aboutDiscord"),
			actionLabel: t("aboutDiscordAction"),
			onOpen: openExternal(VETTA_DISCORD_URL),
		},
		{
			id: "x",
			icon: <span aria-hidden className="icon-[tabler--brand-x] size-4" />,
			title: t("aboutX"),
			actionLabel: t("aboutXAction"),
			onOpen: openExternal(VETTA_X_URL),
		},
		{
			id: "email",
			icon: <span aria-hidden className="icon-[mdi--email-outline] size-4" />,
			title: VETTA_EMAIL,
			actionLabel: t("aboutEmailAction"),
			onOpen: openExternal(`mailto:${VETTA_EMAIL}`),
		},
	];

	return (
		<AboutSettingsView
			appIcon={<SquircleIcon src={iconPreview} className="size-20" />}
			appName="Vetta"
			versionText={updates.currentVersion ? t("aboutVersion", { version: updates.currentVersion }) : ""}
			labels={{
				version: t(SETTINGS_SECTION["about-version"].titleKey),
				community: t(SETTINGS_SECTION["about-community"].titleKey),
				currentVersion: t("appVersion"),
			}}
			sections={{
				version: SETTINGS_SECTION["about-version"],
				community: SETTINGS_SECTION["about-community"],
			}}
			updatesAction={
				<UpdateCheckerAction
					checking={updates.checking}
					labels={updates.labels}
					onCheck={updates.onCheck}
					onViewCurrent={updates.onViewCurrent}
					phase={updates.phase}
					progress={updates.progress}
				/>
			}
			launchTipsAction={
				launchTips
					? {
							title: t("aboutLaunchTips"),
							actionLabel: t("aboutLaunchTipsReplay"),
							onReplay: openLaunchTipsReplay,
						}
					: undefined
			}
			appGuideAction={{
				title: t("startAppGuide"),
				actionLabel: t("startAppGuideAction"),
				onStart: () => {
					openSetupWizard();
					recordSettingsUsage({ tab: "about", action: "selected", target: "setup-guide" });
				},
			}}
			links={links}
		/>
	);
}
