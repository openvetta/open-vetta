import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@vetta-org/ui/dropdown-menu";
import { GlassButton } from "@vetta-org/ui/glass-button";
import { ContextMenuNodes } from "@vetta-org/theme-ui/shared/ContextMenuView";
import { conversationFilterTagId, defaultConversationFilterAtom } from "@shared/store/atoms";
import { cn } from "@shared/lib/utils";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useSidebarProjectFilterModel } from "../../hooks/useSidebarProjectFilterModel";
import { useSidebarSessionViewMenu } from "../../hooks/useSidebarSessionViewMenu";

/** 侧边栏底部右侧的筛选按钮：打开会话列表的过滤、标签、分组、排序与展示设置；筛选生效时图标变色，按项目和按状态两种视图下都在。 */
export function SessionViewMenuButton(): JSX.Element {
	const { t } = useTranslation("project");
	const items = useSidebarSessionViewMenu();
	const label = t("sidebar.view.menu");
	const filteringByTag = conversationFilterTagId(useAtomValue(defaultConversationFilterAtom)) !== null;
	const { filtering: filteringProjects } = useSidebarProjectFilterModel();
	const filtering = filteringByTag || filteringProjects;

	return (
		<DropdownMenu modal={false}>
			<DropdownMenuTrigger asChild>
				<GlassButton
					className="no-drag"
					aria-label={label}
					title={label}
					icon={
						<span
							aria-hidden="true"
							className={cn("icon-[solar--filter-linear] size-4 shrink-0", filtering && "text-primary")}
						/>
					}
				/>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="right" align="end" className="w-max min-w-[170px]">
				<ContextMenuNodes nodes={items} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
