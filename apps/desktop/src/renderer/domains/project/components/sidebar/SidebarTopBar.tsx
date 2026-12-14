import { useAppIcon } from "@shared/hooks/useAppIcon";
import { SidebarTopBar as ThemeSidebarTopBar } from "@vetta-org/theme-ui/sidebar/SidebarTopBar";
import { useTranslation } from "react-i18next";
import { APP_ICON_PREVIEWS } from "@domains/settings/app-icon-previews";
import { SquircleIcon } from "@domains/settings/components/SquircleIcon";
import { SidebarCommandMenuTrigger } from "./SidebarCommandMenuTrigger";

import { SidebarUpdateButton } from "./update/SidebarUpdateButton";

interface SidebarTopBarProps {
	className?: string;
	classNames?: {
		actions?: string;
		brand?: string;
		collapseButton?: string;
	};
	floating: boolean;
	onCollapse?: () => void;
}

/**
 * Desktop adapter：注入 i18n 文案，品牌位放当前选中的应用图标（只在 Windows / Linux 显示，
 * macOS 那里是红绿灯）。
 *
 * 品牌位画的就是任务栏那一枚：两者都取 `build/app-icons/<id>` 的母版，视觉上必须是同一个
 * logo。区别只在显示尺寸——系统图标由系统按超椭圆加遮罩，这里自己用 `SquircleIcon` 裁
 * 同一个形状，所以不能用已经带边距的 `-round` 版本，那会让页头的字形明显小一圈。
 */
export function SidebarTopBar({ className, classNames, floating, onCollapse }: SidebarTopBarProps): JSX.Element {
	const { t } = useTranslation("project");
	const { iconId } = useAppIcon();

	return (
		<ThemeSidebarTopBar
			className={className}
			classNames={classNames}
			actions={<><SidebarUpdateButton /><SidebarCommandMenuTrigger /></>}
			brandIcon={
				<span role="img" aria-label="Vetta" title="Vetta" className="flex shrink-0">
					<SquircleIcon src={APP_ICON_PREVIEWS[iconId]} className="size-[18px]" />
				</span>
			}
			floating={floating}
			labels={{
				hide: t("sidebar.hide"),
			}}
			onCollapse={onCollapse}
		/>
	);
}
