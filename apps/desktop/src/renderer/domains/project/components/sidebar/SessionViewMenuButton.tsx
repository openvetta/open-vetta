import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@vetta-org/ui/dropdown-menu";
import { ContextMenuNodes } from "@vetta-org/theme-ui/shared/ContextMenuView";
import { useTranslation } from "react-i18next";
import { useSidebarSessionViewMenu } from "../../hooks/useSidebarSessionViewMenu";

/** 侧边栏底部右侧的漏斗：打开会话列表的分组与排序设置，按项目和按状态两种视图下都在。 */
export function SessionViewMenuButton(): JSX.Element {
	const { t } = useTranslation("project");
	const items = useSidebarSessionViewMenu();
	const label = t("sidebar.view.menu");

	return (
		<ButtonGroup size="sm" variant="ghost" className="no-drag shrink-0">
			<DropdownMenu modal={false}>
				<DropdownMenuTrigger asChild>
					<ButtonGroupItem
						aria-label={label}
						title={label}
						className="data-[state=open]:bg-foreground/[0.1]"
						icon={<span aria-hidden="true" className="icon-[solar--filter-linear] size-3.5 shrink-0" />}
					/>
				</DropdownMenuTrigger>
				<DropdownMenuContent side="right" align="end" className="w-max min-w-[170px]">
					<ContextMenuNodes nodes={items} />
				</DropdownMenuContent>
			</DropdownMenu>
		</ButtonGroup>
	);
}
