import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@vetta-org/ui/dropdown-menu";
import { GlassButton } from "@vetta-org/ui/glass-button";
import { ContextMenuNodes } from "@vetta-org/theme-ui/shared/ContextMenuView";
import {
	conversationFilterTagId,
	defaultConversationFilterAtom,
	type SidebarSessionGrouping,
	sidebarSessionViewAtom,
} from "@shared/store/atoms";
import { cn } from "@shared/lib/utils";
import { useAtom, useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useSidebarProjectFilterModel } from "../../hooks/useSidebarProjectFilterModel";
import { useSidebarSessionViewMenu } from "../../hooks/useSidebarSessionViewMenu";

const GROUPINGS = [
	{ value: "project", labelKey: "sidebar.view.groupByProject" },
	{ value: "status", labelKey: "sidebar.view.groupByStatus" },
] as const satisfies readonly { value: SidebarSessionGrouping; labelKey: string }[];

/** 菜单顶部的分组切换。切换后菜单不收起，可以接着改下面的设置。 */
function GroupingTabs(): JSX.Element {
	const { t } = useTranslation("project");
	const [{ grouping }, setView] = useAtom(sidebarSessionViewAtom);
	return (
		<DropdownMenuRadioGroup
			aria-label={t("sidebar.view.grouping")}
			value={grouping}
			onValueChange={(value) => setView({ grouping: value as SidebarSessionGrouping })}
		>
			{/* 菜单自己已有背景模糊，按钮组不再叠一层。 */}
			<ButtonGroup role="presentation" blur={false} className="m-1 flex">
				{GROUPINGS.map(({ value, labelKey }) => (
					<DropdownMenuRadioItem key={value} asChild value={value} onSelect={(event) => event.preventDefault()}>
						{/* 选中态由单选项的 aria-checked 表达，不再重复报「按下」。 */}
						<ButtonGroupItem
							active={grouping === value}
							aria-pressed={undefined}
							label={t(labelKey)}
							className="h-6 min-w-0 flex-1 px-2 text-[12px] focus-visible:ring-0 data-highlighted:bg-foreground/[0.07] data-[active]:data-highlighted:bg-foreground/[0.1]"
						/>
					</DropdownMenuRadioItem>
				))}
			</ButtonGroup>
		</DropdownMenuRadioGroup>
	);
}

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
			<DropdownMenuContent side="top" align="start" className="w-max min-w-[170px]">
				<GroupingTabs />
				<ContextMenuNodes nodes={items} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
