import type { PermissionKind, PermissionStatus, PermissionsSnapshot } from "@preload/api";
import { cn } from "@shared/lib/utils";
import { Button } from "@vetta-org/ui/button";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StepHeading } from "../StepHeading";

const SYSTEM_ITEMS = [
	{
		kind: "full-disk-access" as const,
		field: "fullDiskAccess" as const,
		titleKey: "permFullDiskAccess",
		descKey: "permFullDiskAccessDesc",
		icon: "icon-[solar--server-square-linear]",
	},
	{
		kind: "accessibility" as const,
		field: "accessibility" as const,
		titleKey: "permAccessibility",
		descKey: "permAccessibilityDesc",
		icon: "icon-[solar--hand-shake-linear]",
	},
	{
		kind: "screen-recording" as const,
		field: "screenRecording" as const,
		titleKey: "permScreenRecording",
		descKey: "permScreenRecordingDesc",
		icon: "icon-[solar--monitor-camera-linear]",
	},
	{
		kind: "notifications" as const,
		field: "notifications" as const,
		titleKey: "permNotifications",
		descKey: "permNotificationsDesc",
		icon: "icon-[solar--bell-linear]",
		hideStatus: true,
	},
] as const;

function statusClass(status: PermissionStatus): string {
	if (status === "granted") return "text-emerald-600 dark:text-emerald-400";
	return "text-muted-foreground";
}

function PermissionRow({
	action,
	description,
	icon,
	onAction,
	status,
	title,
}: {
	action: string;
	description: string;
	icon: string;
	onAction: () => void;
	status?: { value: PermissionStatus; label: string };
	title: string;
}): JSX.Element {
	return (
		<li className="flex items-start gap-4">
			<span aria-hidden className={cn(icon, "mt-0.5 size-5 shrink-0 text-muted-foreground")} />
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-baseline gap-x-2.5">
					<span className="text-[14px] font-medium text-foreground">{title}</span>
					{status && <span className={cn("text-[11px]", statusClass(status.value))}>{status.label}</span>}
				</div>
				<p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{description}</p>
			</div>
			{status?.value !== "granted" && (
				<Button variant="secondary" size="sm" className="shrink-0 rounded-full px-3" onClick={onAction}>
					{action}
				</Button>
			)}
		</li>
	);
}

export function PermissionsStep(): JSX.Element {
	const { t } = useTranslation(["common", "settings"]);
	const [snapshot, setSnapshot] = useState<PermissionsSnapshot | null>(null);
	const [error, setError] = useState<string | null>(null);

	const refresh = useCallback(async () => {
		try {
			setSnapshot(await window.vetta.permissions.checkAll());
			setError(null);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		}
	}, []);

	useEffect(() => {
		void refresh();
		const onFocus = () => {
			void refresh();
		};
		window.addEventListener("focus", onFocus);
		return () => window.removeEventListener("focus", onFocus);
	}, [refresh]);

	const openPane = useCallback(async (kind: PermissionKind) => {
		try {
			await window.vetta.permissions.openPane(kind);
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		}
	}, []);

	const openComputerUse = useCallback(async () => {
		try {
			await window.vetta.appshot.openOnboarding();
		} catch (err) {
			setError(err instanceof Error ? err.message : String(err));
		}
	}, []);

	const statusLabel = useMemo(
		() =>
			({
				granted: t("settings:granted"),
				denied: t("settings:denied"),
				unknown: t("settings:unknown"),
			}) as const,
		[t],
	);

	return (
		<div className="flex flex-col gap-9">
			<StepHeading title={t("setupWizard.permissions.title")} subtitle={t("setupWizard.permissions.subtitle")} />
			<ul className="flex flex-col gap-6">
				{SYSTEM_ITEMS.map((item) => {
					const status = "hideStatus" in item ? undefined : snapshot?.[item.field];
					return (
						<PermissionRow
							key={item.kind}
							icon={item.icon}
							title={t(`settings:${item.titleKey}`)}
							description={t(`settings:${item.descKey}`)}
							status={status && { value: status, label: statusLabel[status] }}
							action={t("settings:goToAuthorize")}
							onAction={() => void openPane(item.kind)}
						/>
					);
				})}
				<PermissionRow
					icon="icon-[solar--window-frame-linear]"
					title={t("setupWizard.permissions.computerUseTitle")}
					description={t("setupWizard.permissions.computerUseDesc")}
					action={t("settings:appshotSetupPermissions")}
					onAction={() => void openComputerUse()}
				/>
			</ul>
			{error && <p className="text-[12px] text-destructive">{error}</p>}
		</div>
	);
}
