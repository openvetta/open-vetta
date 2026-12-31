import type { JSX, ReactNode } from "react";
import { cn } from "@vetta-org/ui/utils";

export interface PageHeaderActionGroupProps {
	children?: ReactNode;
	className?: string;
}

export function PageHeaderActionGroup({ children, className }: PageHeaderActionGroupProps): JSX.Element {
	return (
		<div className={cn("no-drag flex shrink-0 items-center gap-1 has-[[data-header-shrink]]:min-w-0 has-[[data-header-shrink]]:shrink", className)}>
			{children}
		</div>
	);
}
