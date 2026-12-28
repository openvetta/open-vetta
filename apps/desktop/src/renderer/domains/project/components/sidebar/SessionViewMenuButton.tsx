import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@vetta-org/ui/dropdown-menu";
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
		<ButtonGroup variant="ghost" className="no-drag shrink-0">
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<ButtonGroupItem
						aria-label={label}
						title={label}
						className="w-7 data-[state=open]:bg-foreground/[0.1]"
						icon={
							<span
								aria-hidden="true"
								className={cn("icon-[famicons--filter-circle-outline] size-4 shrink-0", filtering && "text-primary")}
							/>
						}
					/>
				</DropdownMenuTrigger>
				<DropdownMenuContent side="right" align="end" className="w-max min-w-[170px]">
					<ContextMenuNodes nodes={items} />
				</DropdownMenuContent>
			</DropdownMenu>
		</ButtonGroup>
	);
}
