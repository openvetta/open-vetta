import type { JSX, ReactNode } from "react";
import { ActionApprovalStage } from "./ActionApprovalStage";

export interface AppearanceApprovalDrawerViewLabels {
	readonly confirm: string;
	readonly permission: string;
	readonly reject: string;
	readonly responding: string;
}

export interface AppearanceApprovalDrawerViewProps {
	readonly canConfirm: boolean;
	readonly children: ReactNode;
	readonly countdown: string;
	readonly error: string | null;
	readonly labels: AppearanceApprovalDrawerViewLabels;
	readonly onConfirm: () => void;
	readonly onReject: () => void;
	readonly responding: boolean;
	readonly summary: string;
	readonly title: string;
}

export function AppearanceApprovalDrawerView({
	canConfirm,
	children,
	countdown,
	error,
	labels,
	onConfirm,
	onReject,
	responding,
	summary,
	title,
}: AppearanceApprovalDrawerViewProps): JSX.Element {
	return (
		<ActionApprovalStage
			title={title}
			summary={summary}
			icon="icon-[solar--palette-linear]"
			surfaceSlot="root.approval.appearance.panel"
			labels={labels}
			responding={responding}
			countdown={countdown}
			canConfirm={canConfirm}
			error={error}
			onReject={onReject}
			onConfirm={onConfirm}
		>
			{children}
		</ActionApprovalStage>
	);
}
