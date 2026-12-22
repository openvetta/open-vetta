import { PreviewableImage } from "@shared/components/PreviewableImage";
import { useTranslation } from "react-i18next";
import swarmEn from "../assets/swarm-en.webp";
import swarmZh from "../assets/swarm-zh.webp";
import { LaunchTipCard, LaunchTipPath, LaunchTipSlideLayout } from "../components/LaunchTipSlideLayout";

export function SwarmLaunchTipSlide(): JSX.Element {
	const { t, i18n } = useTranslation("common");
	const imageSrc = i18n.language?.startsWith("en") ? swarmEn : swarmZh;
	return (
		<LaunchTipCard>
			<PreviewableImage
				src={imageSrc}
				alt={t("launchTips.swarm.imageAlt")}
				className="mb-4 aspect-video w-full rounded-xl"
				imageClassName="h-full w-full object-cover"
			/>
			<LaunchTipSlideLayout
				eyebrow={t("launchTips.swarm.eyebrow")}
				title={t("launchTips.swarm.title")}
				description={t("launchTips.swarm.description")}
			>
				<div className="flex items-start gap-2 rounded-xl bg-muted/50 px-3.5 py-2.5 text-[12px] leading-relaxed text-foreground/90">
					<span aria-hidden className="icon-[solar--info-circle-linear] mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
					<span>{t("launchTips.swarm.retiredNotice")}</span>
				</div>
				<LaunchTipPath
					segments={[t("launchTips.swarm.pathSettings"), t("launchTips.swarm.pathSwarm")]}
				/>
			</LaunchTipSlideLayout>
		</LaunchTipCard>
	);
}
