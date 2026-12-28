import { cn } from "@shared/lib/utils";
import { SessionViewMenuButton } from "./SessionViewMenuButton";
import { SettingsMenu } from "./settings-menu/SettingsMenu";
import { SpaceSwitcher } from "./SpaceSwitcher";

interface SidebarBottomBarProps {
	className?: string;
	classNames?: {
		settings?: string;
	};
}

/** 底部三段：左侧设置、中间工作空间胶囊、右侧筛选菜单；两侧等宽，胶囊才真正居中。 */
export function SidebarBottomBar({ className, classNames }: SidebarBottomBarProps): JSX.Element {
	return (
		<div className={cn("flex min-w-0 items-center gap-2 px-2 py-1.5", className)}>
			<div className={cn("shrink-0", classNames?.settings)}>
				<SettingsMenu />
			</div>
			<SpaceSwitcher />
			<SessionViewMenuButton />
		</div>
	);
}
