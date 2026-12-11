import type { JSX } from "react";
import { MotionSelect } from "./MotionSelect";
import { SettingRow } from "./SettingChrome";

/** 一个可选的命令 shell。与 `@vetta/runtime-node` 的 `ShellCandidate` 同形，但不依赖它。 */
export interface EnvironmentShellCandidateView {
	readonly path: string;
	readonly name: string;
	readonly kind: "powershell" | "posix" | "cmd" | "wsl-launcher" | "unknown";
	/** 同种壳的区分名，例如 `PowerShell 7`；有就优先显示它，否则显示 `name`。 */
	readonly qualifier?: string;
	readonly version?: string;
}

export interface EnvironmentShellLabels {
	readonly title: string;
	readonly description: string;
	readonly auto: string;
	readonly autoHint: string;
	readonly change: string;
	readonly chooseTitle: string;
	readonly chooseDescription: string;
	readonly cancel: string;
	readonly empty: string;
	readonly customPath: string;
	readonly customPathPlaceholder: string;
	readonly customPathHint: string;
	readonly save: string;
	/** POSIX 壳的补充说明：命令语法会跟着变。 */
	readonly posixHint: string;
	readonly refresh: string;
	/** 下拉里代表「自动选择」的那一项的值。 */
	readonly autoValue: string;
	readonly customValue: string;
}

export interface EnvironmentShellRowViewProps {
	/** 当前生效的 shell；`null` 表示自动选择。 */
	readonly current: EnvironmentShellCandidateView | null;
	readonly candidates: readonly EnvironmentShellCandidateView[];
	readonly loading: boolean;
	readonly labels: EnvironmentShellLabels;
	/** 下拉直接选一个路径，或选「自动选择」。切换不需要再进对话框。 */
	readonly onSelect: (path: string | null) => void;
	/** 打开对话框，用于填自定义路径。 */
	readonly onChange: () => void;
}

const TRIGGER_CLASS = "min-w-0 max-w-[200px]";

/** 触发器旁边按钮的皮，与 Git 行、运行时行的按钮同源。 */
const BUTTON_CLASS =
	"flex shrink-0 items-center gap-1.5 rounded-lg border border-input bg-secondary px-3 py-1.5 text-[12px] text-foreground transition-colors hover:bg-accent";

/**
 * 下拉项与触发器上显示的名字。
 *
 * 一台机器同时装 pwsh 7 和 Windows PowerShell 是常态，两个都写 `PowerShell` 就没法选；
 * 有区分名就优先用它。版本号本身不进来——它属于下方那行说明。
 */
function labelOf(candidate: EnvironmentShellCandidateView): string {
	return candidate.qualifier ?? candidate.name;
}

/**
 * 命令 Shell 行：下拉直接切换，自定义路径走旁边的「更改」。
 *
 * 之前只有一个「更改」按钮，当前是「自动选择」时界面上完全看不到还有哪些壳可选——
 * 用户得先点进去才知道能换。下拉把可选范围直接摆出来，切换是一次点击。
 *
 * 下拉项只放名字。版本号和完整路径都从 `--version` / 候选路径里来的，长度不受控
 * （bash 一行能到 70 字符，cmd 的版本号里还夹着本地化方括号），塞进选项里会把面板撑到
 * 溢出屏幕。当前值的版本与路径改在行下方那一行显示，那里可以换行。
 */
export function EnvironmentShellRowView({
	candidates,
	current,
	labels,
	loading,
	onChange,
	onSelect,
}: EnvironmentShellRowViewProps): JSX.Element {
	const value = current?.path ?? labels.autoValue;
	const detail = current ? [current.version, current.path].filter(Boolean).join(" · ") : labels.autoHint;
	const isPosix = current?.kind === "posix";
	// 自定义路径不在候选里：仍要作为一项列出来，否则触发器会显示成「自动选择」，用户以为配置丢了。
	const orphan = current && !candidates.some((candidate) => candidate.path === current.path) ? current : null;
	const options = [
		{ value: labels.autoValue, label: labels.auto },
		...candidates.map((candidate) => ({ value: candidate.path, label: labelOf(candidate) })),
		...(orphan ? [{ value: orphan.path, label: labelOf(orphan) }] : []),
	];

	return (
		<>
			<SettingRow title={labels.title} description={labels.description} border={false}>
				<div className="flex items-center gap-2">
					<MotionSelect
						value={value}
						options={options}
						disabled={loading}
						aria-label={labels.title}
						triggerClassName={TRIGGER_CLASS}
						onValueChange={(next) => onSelect(next === labels.autoValue ? null : next)}
					/>
					<button type="button" className={BUTTON_CLASS} onClick={onChange}>
						<span className="icon-[mdi--pencil-outline] h-3.5 w-3.5 text-muted-foreground" />
						{labels.change}
					</button>
				</div>
			</SettingRow>
			{/* 与 Git 行一致：说明挂在卡片内的 px-5 缩进里，跟着行一起在卡片里成组。 */}
			<div className="px-5 pb-4 text-[12px] leading-relaxed text-muted-foreground">
				<p className="break-all">{detail}</p>
				{isPosix && <p className="mt-1">{labels.posixHint}</p>}
			</div>
		</>
	);
}
