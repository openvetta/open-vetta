import type { JSX } from "react";
import { SettingRow } from "./SettingChrome";

/** 一个可选的命令 shell。与 `@vetta/runtime-node` 的 `ShellCandidate` 同形，但不依赖它。 */
export interface EnvironmentShellCandidateView {
	readonly path: string;
	readonly name: string;
	readonly kind: "powershell" | "posix" | "cmd" | "wsl-launcher" | "unknown";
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

const SELECT_CLASS =
	"min-w-0 max-w-[280px] rounded-lg border border-input bg-secondary px-2.5 py-1.5 text-[13px] text-foreground";

/**
 * 命令 Shell 行：下拉直接切换，自定义路径走旁边的「更改」。
 *
 * 之前只有一个「更改」按钮，当前是「自动选择」时界面上完全看不到还有哪些壳可选——
 * 用户得先点进去才知道能换。下拉把可选范围直接摆出来，切换是一次点击。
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

	return (
		<>
			<SettingRow title={labels.title} description={labels.description} border={false}>
				<div className="flex items-center gap-2">
					<select
						className={SELECT_CLASS}
						value={value}
						disabled={loading}
						aria-label={labels.title}
						onChange={(event) => {
							const next = event.target.value;
							onSelect(next === labels.autoValue ? null : next);
						}}
					>
						<option value={labels.autoValue}>{labels.auto}</option>
						{candidates.map((candidate) => (
							<option key={candidate.path} value={candidate.path}>
								{candidate.name}
								{candidate.version ? ` · ${candidate.version}` : ""}
							</option>
						))}
						{/* 自定义路径不在候选里：仍要作为当前值出现在下拉中，否则会显示成「自动选择」。 */}
						{current && !candidates.some((candidate) => candidate.path === current.path) && (
							<option value={current.path}>{current.name}</option>
						)}
					</select>
					<button
						type="button"
						className="flex shrink-0 items-center gap-1.5 rounded-lg border border-input bg-secondary px-3 py-1.5 text-[12px] text-foreground transition-colors hover:bg-accent"
						onClick={onChange}
					>
						<span className="icon-[mdi--pencil-outline] h-3.5 w-3.5 text-muted-foreground" />
						{labels.change}
					</button>
				</div>
			</SettingRow>
			<div className="px-5 pb-4 text-[12px] leading-relaxed text-muted-foreground">
				<p className="break-all">{detail}</p>
				{isPosix && <p className="mt-1">{labels.posixHint}</p>}
			</div>
		</>
	);
}
