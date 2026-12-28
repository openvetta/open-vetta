import { openVettaGithub } from "@shared/github";
import { Button } from "@vetta-org/ui/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StepHeading } from "../StepHeading";

const HIGHLIGHTS = [
	{ icon: "icon-[solar--chat-round-line-linear]", key: "chat" as const },
	{ icon: "icon-[solar--magic-stick-3-linear]", key: "skills" as const },
	{ icon: "icon-[solar--widget-2-linear]", key: "automation" as const },
] as const;

/** 请用户去 GitHub 点 Star。应用查不到有没有真的点，打开后只道谢，不写「已点」。 */
function StarInvite(): JSX.Element {
	const { t } = useTranslation("common");
	const [opened, setOpened] = useState(false);

	return (
		<section className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-muted p-5 dark:bg-card">
			<span aria-hidden className="icon-[mdi--github] size-7 shrink-0 text-foreground" />
			<div className="min-w-[180px] flex-1">
				<h3 className="text-[14px] font-medium text-foreground">{t("setupWizard.star.title")}</h3>
				<p aria-live="polite" className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
					{t(opened ? "setupWizard.star.opened" : "setupWizard.star.desc")}
				</p>
			</div>
			<Button
				variant="outline"
				className="group h-9 shrink-0 gap-1.5 rounded-full px-4"
				onClick={() => {
					openVettaGithub();
					setOpened(true);
				}}
			>
				<span
					aria-hidden
					className="icon-[solar--star-bold] size-4 text-amber-400 transition-transform duration-300 ease-out group-hover:scale-110 group-hover:rotate-[72deg] motion-reduce:transition-none"
				/>
				{t("setupWizard.star.action")}
			</Button>
		</section>
	);
}

export function WelcomeStep(): JSX.Element {
	const { t } = useTranslation("common");

	return (
		<div className="flex flex-col gap-9">
			<div>
				<img src="./icon.png" alt="" width={64} height={64} draggable={false} className="mb-6 size-16" />
				<StepHeading title={t("setupWizard.welcome.title")} subtitle={t("setupWizard.welcome.subtitle")} />
			</div>
			<ul className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-8 gap-y-6">
				{HIGHLIGHTS.map((item) => (
					<li key={item.key}>
						<span aria-hidden className={`${item.icon} block size-5 text-primary`} />
						<div className="mt-3 text-[13px] font-medium text-foreground">
							{t(`setupWizard.welcome.highlights.${item.key}.title`)}
						</div>
						<p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
							{t(`setupWizard.welcome.highlights.${item.key}.desc`)}
						</p>
					</li>
				))}
			</ul>
			<StarInvite />
		</div>
	);
}
