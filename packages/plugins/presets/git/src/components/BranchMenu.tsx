import { useTranslation } from "@vetta-org/plugin-sdk";
import { DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@vetta-org/ui";
import type { ReactNode } from "react";
import type { BranchRef, GraphScope } from "../git/types";

/**
 * Menu values carry the scope, so local `dev` and remote `origin/dev` never
 * collide; an empty name (`local:`) stands for every branch of the scope.
 */
export function branchValue(scope: GraphScope, name: string | null): string {
	return `${scope}:${name ?? ""}`;
}

function parseBranchValue(value: string): { scope: GraphScope; name: string | null } {
	const split = value.indexOf(":");
	return { scope: value.slice(0, split) as GraphScope, name: value.slice(split + 1) || null };
}

/** The branches of both scopes with the current one ticked; shared by the branch switcher and the history filter. */
export function BranchMenuContent({
	value,
	branches,
	allLabels,
	align = "start",
	leading,
	onPick,
}: {
	value: string;
	branches: Record<GraphScope, readonly BranchRef[]>;
	/** Offers "every branch" at the top of each scope. */
	allLabels?: Record<GraphScope, string>;
	align?: "start" | "end";
	/** Items above the branches. */
	leading?: ReactNode;
	onPick: (scope: GraphScope, name: string | null) => void;
}): JSX.Element {
	const { t } = useTranslation();
	return (
		// 分支名可以很长：浮层给一档固定宽度，名字自己截断，悬停看全名。
		<DropdownMenuContent align={align} data-vetta-plugin-root="git" className="max-h-80 w-64">
			{leading}
			<DropdownMenuRadioGroup
				value={value}
				onValueChange={(next) => {
					const { scope, name } = parseBranchValue(next);
					onPick(scope, name);
				}}
			>
				{(["local", "remote"] as const).map(
					(scope) =>
						(allLabels || branches[scope].length > 0) && (
							<div key={scope}>
								<DropdownMenuLabel>{t(scope === "local" ? "branch.scopeLocal" : "branch.scopeRemote")}</DropdownMenuLabel>
								{allLabels && <DropdownMenuRadioItem value={branchValue(scope, null)}>{allLabels[scope]}</DropdownMenuRadioItem>}
								{branches[scope].map(({ name }) => (
									<DropdownMenuRadioItem key={name} value={branchValue(scope, name)} title={name}>
										<span className="min-w-0 truncate">{name}</span>
									</DropdownMenuRadioItem>
								))}
							</div>
						),
				)}
			</DropdownMenuRadioGroup>
		</DropdownMenuContent>
	);
}
