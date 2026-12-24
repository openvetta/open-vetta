import { cn } from "@vetta-org/ui/utils";
import type { JSX } from "react";

export interface SessionRowMoreButtonProps {
	/** Tailwind radius class matching the row it sits in. */
	className?: string;
	label?: string;
	onOpen: (event: React.MouseEvent) => void;
}

/**
 * 会话行右侧的「更多」入口，hover 时出现，点开的菜单与右键完全一致。
 *
 * 它是行内的普通 flex 项：平时宽度为 0，出现时占据自己的宽度、标题随之让位，所以不需要
 * 渐隐蒙层。不用 display:none，是为了键盘仍能聚焦到它；宽度不做过渡，避免标题逐帧重排。
 * 行的选中区本身是 <button>，按钮不能嵌套按钮，因此两者并列、底色由外层行容器画。
 */
export function SessionRowMoreButton({
	className,
	label,
	onOpen,
}: SessionRowMoreButtonProps): JSX.Element {
	const open = (event: React.MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
		onOpen(event);
	};
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			data-session-more-trigger="true"
			onClick={open}
			onContextMenu={open}
			className={cn(
				"flex w-0 shrink-0 items-center justify-center overflow-hidden opacity-0",
				"group-hover/session-row:w-8 group-hover/session-row:opacity-100",
				"focus-visible:w-8 focus-visible:opacity-100",
				className,
			)}
		>
			<span className="icon-[solar--menu-dots-bold] h-4 w-4 shrink-0 text-muted-foreground" />
		</button>
	);
}
