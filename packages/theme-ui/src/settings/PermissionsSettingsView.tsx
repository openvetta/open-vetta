import type { JSX } from "react";
import { Button, cn } from "@vetta-org/ui";
import { MotionSelect } from "./MotionSelect";
import { SettingRow, SettingSection, type SettingSectionMeta } from "./SettingChrome";

export type PermissionStatusView = "granted" | "denied" | "unknown";

export interface PermissionItemView {
	readonly description: string;
	readonly hideStatus?: boolean;
	readonly id: string;
	readonly status: PermissionStatusView;
	readonly title: string;
}

export interface ExecutionSecurityViewProps {
	readonly executionMode: string;
	readonly onExecutionModeChange: (mode: string) => void;
	readonly sandboxUnavailableReason: string | null;
	readonly labels: {
		readonly sectionTitle: string;
		readonly title: string;
		readonly description: string;
		readonly fullAccess: string;
		readonly useSandbox: string;
	};
}

export interface PermissionsSettingsViewLabels {
	readonly checkInSystemSettings: string;
	readonly goToAuthorize: string;
	readonly sectionSystem: string;
	readonly status: Record<PermissionStatusView, string>;
	readonly subtitle: string;
	readonly title: string;
}

export interface PermissionsSettingsViewProps {
	readonly error: string | null;
	readonly execution?: ExecutionSecurityViewProps;
	readonly executionSection?: SettingSectionMeta;
	readonly items: readonly PermissionItemView[];
	readonly labels: PermissionsSettingsViewLabels;
	readonly onOpen: (id: string) => void;
	readonly section: SettingSectionMeta;
}

const STATUS_DOT: Record<PermissionStatusView, string> = {
	granted: "bg-emerald-500",
	denied: "bg-amber-500",
	unknown: "bg-muted-foreground/50",
};

const STATUS_TEXT_CLASS: Record<PermissionStatusView, string> = {
	granted: "text-emerald-500",
	denied: "text-amber-500",
	unknown: "text-muted-foreground",
};

function StatusBadge({
	labels,
	status,
}: {
	labels: PermissionsSettingsViewLabels["status"];
	status: PermissionStatusView;
}): JSX.Element {
	return (
		<span className={cn("inline-flex items-center gap-1.5 text-[12px]", STATUS_TEXT_CLASS[status])}>
			<span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[status])} />
			{labels[status]}
		</span>
	);
}

export function PermissionsSettingsView({
	error,
	execution,
	executionSection,
	items,
	labels,
	onOpen,
	section,
}: PermissionsSettingsViewProps): JSX.Element {
	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
			<h1 className="mb-1.5 text-[20px] font-bold text-foreground">{labels.title}</h1>
			<p className="mb-6 text-[13px] text-muted-foreground">{labels.subtitle}</p>

			{error && (
				<div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-2.5 text-[12px] text-destructive">
					{error}
				</div>
			)}

			{execution && executionSection ? (
				<SettingSection title={execution.labels.sectionTitle} section={executionSection}>
					<SettingRow
						title={execution.labels.title}
						description={execution.labels.description}
						border={false}
					>
						<MotionSelect
							value={execution.executionMode}
							onValueChange={execution.onExecutionModeChange}
							options={[
								{ value: "full-access", label: execution.labels.fullAccess },
								{
									value: "sandbox",
									label: execution.labels.useSandbox,
									disabled: Boolean(execution.sandboxUnavailableReason),
									title: execution.sandboxUnavailableReason ?? undefined,
								},
							]}
						/>
					</SettingRow>
				</SettingSection>
			) : null}

			{items.length > 0 ? (
				<SettingSection title={labels.sectionSystem} section={section}>
					{items.map((item, idx) => {
						const isGranted = item.status === "granted";
						const buttonLabel =
							item.hideStatus || isGranted ? labels.checkInSystemSettings : labels.goToAuthorize;
						return (
							<SettingRow
								key={item.id}
								title={item.title}
								description={item.description}
								border={idx < items.length - 1}
							>
								<div className="flex items-center gap-3">
									{!item.hideStatus && <StatusBadge status={item.status} labels={labels.status} />}
									<Button variant="field" onClick={() => onOpen(item.id)}>
										<span className="icon-[mdi--open-in-new] h-3.5 w-3.5 text-muted-foreground" />
										{buttonLabel}
									</Button>
								</div>
							</SettingRow>
						);
					})}
				</SettingSection>
			) : null}
		</div>
	);
}
