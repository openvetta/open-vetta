import { useHeroOrnament } from "@shared/hooks/useHeroOrnament";
import { AgentModeIconToggle } from "./AgentModeIconToggle";
import { ornamentReservedWidth } from "./ornament/ornament-layout";
import { NewSessionProjectSelector } from "./project-selector/NewSessionProjectSelector";
import type { ProjectOption, ProjectSelection } from "./project-selector/project-selection";
import { NewSessionAgentSelector } from "./NewSessionAgentSelector";
import type { NewSessionTargetKey } from "./target";
import { useSlotWidth } from "./useSlotWidth";

interface NewSessionOptionsRowProps {
	readonly selection: ProjectSelection;
	readonly options: readonly ProjectOption[];
	readonly takenNames: readonly string[];
	readonly creatingProject: boolean;
	readonly onSelectProject: (cwd: string | null) => void;
	readonly onSelectPendingProject: (name: string) => void;
	readonly targetKey?: NewSessionTargetKey | null;
	readonly onSelectTarget?: (targetKey: NewSessionTargetKey | null) => void;
	/** 窄插槽下项目选择器改挂到输入框下方，这一行只留模式与智能体两枚 chip。 */
	readonly showProjectSelector?: boolean;
}

/**
 * hero 与输入框之间的会话前置选项：左边选项目，右边选工作模式。
 *
 * 工作模式原本挂在 hero 内部，那里可以被主题整块替换（`chat.newSessionHero`），
 * 而它是全 App 唯一的模式入口；搬到这一行后不再依赖 hero 的实现。
 *
 * 两枚 chip（模式与智能体）之外的项目选择器放不下时，由 `showProjectSelector` 摘掉它，
 * 改由 NewSessionPageView 挂到输入框下方——它是这一行里文案最长到不可控的一枚（项目名任意长）。
 * 分支 chip 已住进输入框工具栏左侧（ADR-0172），不再参与这一行的宽度竞争。
 *
 * 右侧装饰件（Vivi/马里奥/插件图）右锚在同一个 max-w-2xl 容器上，与这一行叠在同一块
 * 横向区域里。装饰件可见时在行的右侧预留它占掉的宽度，chip 在剩余空间里收缩和省略，
 * 不会伸到素材下面被遮挡。
 */
export function NewSessionOptionsRow({
	selection,
	options,
	takenNames,
	creatingProject,
	onSelectProject,
	onSelectPendingProject,
	targetKey = null,
	onSelectTarget = () => undefined,
	showProjectSelector = true,
}: NewSessionOptionsRowProps): JSX.Element {
	const { ornament } = useHeroOrnament();
	const slot = useSlotWidth();
	const reservedRight = ornamentReservedWidth(ornament, slot.width);

	return (
		// 与 hero 标题、输入框卡片共用 max-w-2xl 且不加横向 padding：两枚 chip 都有可见容器，
		// 容器左缘直接压在标题文字的基线上，不需要光学补偿。外层只负责量宽度，padding 加在内层
		// 上，避免预留宽度反过来影响 ResizeObserver 的测量结果。
		<div ref={slot.ref} className="mx-auto mb-4 w-full max-w-2xl">
			<div
				className="flex items-center gap-2"
				data-testid="new-session-options-row"
				style={reservedRight > 0 ? { paddingRight: reservedRight } : undefined}
			>
				<AgentModeIconToggle />
				{showProjectSelector && (
					<NewSessionProjectSelector
						selection={selection}
						options={options}
						takenNames={takenNames}
						creating={creatingProject}
						onSelectProject={onSelectProject}
						onSelectPendingProject={onSelectPendingProject}
					/>
				)}
				<NewSessionAgentSelector selectedKey={targetKey} onSelect={onSelectTarget} />
			</div>
		</div>
	);
}
