import { cn } from "@shared/lib/utils";
import { type SidebarSessionGrouping, sidebarSessionViewAtom } from "@shared/store/atoms";
import { StageChoiceCard } from "@vetta-org/theme-ui/shared";
import { useAtom } from "jotai";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StepHeading } from "../StepHeading";

type SampleStatus = "waiting" | "running" | "unread";

/** 状态图标与侧边栏会话行一致，但不做动画：这里只是示意。 */
function SampleStatusIcon({ status }: { status: SampleStatus }): JSX.Element {
	switch (status) {
		case "waiting":
			return <span className="icon-[solar--question-circle-bold] size-3 shrink-0 text-amber-500" />;
		case "running":
			return <span className="size-2.5 shrink-0 rounded-full border border-dashed border-muted-foreground" />;
		case "unread":
			return <span className="mx-0.5 size-1.5 shrink-0 rounded-full bg-primary" />;
	}
}

function SampleRow({ detail, status, title }: { detail?: string; status: SampleStatus; title: string }): JSX.Element {
	return (
		<span className="flex items-center gap-1.5 rounded-md bg-foreground/[0.05] px-2 py-1 text-[11px] leading-4">
			<span className="min-w-0 flex-1 truncate text-foreground">{title}</span>
			{detail ? <span className="shrink-0 text-[10px] text-muted-foreground">{detail}</span> : null}
			<SampleStatusIcon status={status} />
		</span>
	);
}

function SampleGroup({ children, icon, label }: { children: ReactNode; icon?: string; label: string }): JSX.Element {
	return (
		<span className="flex flex-col gap-1">
			<span className="flex items-center gap-1 text-[10px] leading-4 font-medium text-muted-foreground">
				{icon ? <span className={cn(icon, "size-3 shrink-0")} /> : null}
				<span className="truncate">{label}</span>
			</span>
			{children}
		</span>
	);
}

/** 同样的三条会话按两种方式排一遍，差别只在分组。 */
function GroupingPreview({ grouping }: { grouping: SidebarSessionGrouping }): JSX.Element {
	const { t } = useTranslation(["common", "project"]);
	const website = t("setupWizard.sessionGrouping.sample.website");
	const report = t("setupWizard.sessionGrouping.sample.report");
	const waiting = t("setupWizard.sessionGrouping.sample.waiting");
	const running = t("setupWizard.sessionGrouping.sample.running");
	const unread = t("setupWizard.sessionGrouping.sample.unread");
	return (
		<span aria-hidden="true" className="flex h-44 flex-col gap-2.5 overflow-hidden">
			{grouping === "project" ? (
				<>
					<SampleGroup icon="icon-[tabler--folder]" label={website}>
						<SampleRow title={waiting} status="waiting" />
						<SampleRow title={running} status="running" />
					</SampleGroup>
					<SampleGroup icon="icon-[tabler--folder]" label={report}>
						<SampleRow title={unread} status="unread" />
					</SampleGroup>
				</>
			) : (
				<>
					<SampleGroup label={t("project:sidebar.view.statusWaiting")}>
						<SampleRow title={waiting} detail={website} status="waiting" />
					</SampleGroup>
					<SampleGroup label={t("project:sidebar.view.statusActive")}>
						<SampleRow title={running} detail={website} status="running" />
					</SampleGroup>
					<SampleGroup label={t("project:sidebar.view.statusUnread")}>
						<SampleRow title={unread} detail={report} status="unread" />
					</SampleGroup>
				</>
			)}
		</span>
	);
}

const OPTIONS = [
	{
		value: "project",
		titleKey: "setupWizard.sessionGrouping.project",
		descKey: "setupWizard.sessionGrouping.projectDesc",
	},
	{
		value: "status",
		titleKey: "setupWizard.sessionGrouping.status",
		descKey: "setupWizard.sessionGrouping.statusDesc",
	},
] as const satisfies readonly { value: SidebarSessionGrouping; titleKey: string; descKey: string }[];

/** 选侧边栏按项目还是按状态分组；与筛选菜单顶部的切换是同一个设置，点选即生效。 */
export function SessionGroupingStep(): JSX.Element {
	const { t } = useTranslation("common");
	const [{ grouping }, setView] = useAtom(sidebarSessionViewAtom);

	return (
		<div className="flex flex-col gap-9">
			<StepHeading
				title={t("setupWizard.sessionGrouping.title")}
				subtitle={t("setupWizard.sessionGrouping.subtitle")}
			/>
			<div
				role="radiogroup"
				aria-label={t("setupWizard.sessionGrouping.title")}
				className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4"
			>
				{OPTIONS.map(({ value, titleKey, descKey }) => (
					<StageChoiceCard
						key={value}
						role="radio"
						selected={grouping === value}
						onClick={() => setView({ grouping: value })}
						className="flex flex-col p-5"
					>
						<GroupingPreview grouping={value} />
						<span className="mt-5 text-[14px] font-medium text-foreground">{t(titleKey)}</span>
						<span className="mt-1.5 text-[12px] leading-relaxed text-muted-foreground">{t(descKey)}</span>
					</StageChoiceCard>
				))}
			</div>
		</div>
	);
}
