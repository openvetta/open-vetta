import { FileIcon } from "@vetta-org/theme-ui/plugin-ui";
import type { MouseEvent, ReactNode } from "react";
import { useEffect, useRef } from "react";
import { splitPath } from "../git/paths";

/**
 * One file in the panel's lists, drawn like a row of the host's file panel: the
 * same type icon, height and selection fill, with the directory dimmed after the
 * name and what happened to the file at the end.
 */
export function FileRow({
	path,
	origPath,
	active = false,
	selected = false,
	dimmed = false,
	meta,
	action,
	onClick,
	onContextMenu,
}: {
	path: string;
	origPath?: string;
	/** Its diff is the one on screen. */
	active?: boolean;
	/** Part of a multi-selection. */
	selected?: boolean;
	/** Put back: struck through, still listed. */
	dimmed?: boolean;
	/** Line counts or a short tag at the end of the row. */
	meta?: ReactNode;
	/** Button that takes the place of `meta` while the row is hovered or focused. */
	action?: ReactNode;
	onClick: (event: MouseEvent) => void;
	onContextMenu?: (event: MouseEvent) => void;
}): JSX.Element {
	const { dir, name } = splitPath(path);
	const rowRef = useRef<HTMLDivElement>(null);

	// 右侧滚到别的文件时，列表里对应的行也要看得见。
	useEffect(() => {
		if (active) rowRef.current?.scrollIntoView?.({ block: "nearest" });
	}, [active]);

	return (
		<div
			ref={rowRef}
			className={`group/row relative flex h-[26px] shrink-0 items-center transition-colors ${
				active || selected ? "bg-accent" : "hover:bg-accent/50"
			}`}
		>
			<button
				type="button"
				onClick={onClick}
				onContextMenu={onContextMenu}
				title={origPath ? `${origPath} → ${path}` : path}
				aria-current={active || undefined}
				aria-pressed={selected}
				className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-3 text-left text-[12px] text-foreground outline-none focus-visible:bg-accent/50"
			>
				<FileIcon name={path} className={dimmed ? "opacity-40" : ""} />
				<span className={`max-w-full truncate ${dir ? "shrink-0" : "min-w-0"} ${dimmed ? "text-muted-foreground line-through" : ""}`}>{name}</span>
				<span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground/70">{dir.replace(/\/$/, "")}</span>
				{meta && (
					<span
						className={`flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground ${
							action ? "group-focus-within/row:invisible group-hover/row:invisible" : ""
						}`}
					>
						{meta}
					</span>
				)}
			</button>
			{action && (
				<span className="absolute right-1.5 flex opacity-0 transition-opacity focus-within:opacity-100 group-hover/row:opacity-100">{action}</span>
			)}
		</div>
	);
}
