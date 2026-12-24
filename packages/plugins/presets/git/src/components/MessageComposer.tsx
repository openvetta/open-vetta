import { cn } from "@vetta-org/ui";
import type { ComponentProps, ReactNode } from "react";

/**
 * The writing area at the foot of the file column, shaped like the chat's input
 * bar: a commit message in the changes view, feedback for the agent in the
 * last-turn view. It grows with the text and then scrolls, so the file list
 * above keeps its height.
 */
export function MessageComposer({
	actions,
	notice,
	busy = false,
	...textarea
}: {
	/** The row under the text: a secondary action on the left, the main one on the right. */
	actions: ReactNode;
	/** One line of status above the actions. */
	notice?: ReactNode;
	/** Text is being written for the user. */
	busy?: boolean;
} & ComponentProps<"textarea">): JSX.Element {
	return (
		<div className="shrink-0 p-2">
			<div
				className={cn(
					"overflow-hidden rounded-xl border border-border bg-[var(--input-bar-bg,var(--card))] shadow-sm transition-[border-color,box-shadow]",
					"focus-within:border-ring/60 focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_16%,transparent)]",
					busy && "border-[color-mix(in_srgb,var(--git-ai)_45%,transparent)]",
				)}
			>
				<textarea
					rows={2}
					{...textarea}
					className="block max-h-52 min-h-[60px] w-full resize-none bg-transparent px-3 pb-1 pt-2.5 text-[12.5px] leading-5 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground/70"
				/>
				{notice && <div className="px-3 pb-1 text-[11px] text-muted-foreground">{notice}</div>}
				<div className="flex items-center justify-between gap-2 p-1.5">{actions}</div>
			</div>
		</div>
	);
}
