import type { JSX } from "react";
import { cn } from "@vetta-org/ui";
import { SettingSection, type SettingSectionMeta } from "./SettingChrome";

export interface CodemodeSettingsSectionOption<T extends string> {
	readonly value: T;
	readonly label: string;
	readonly description: string;
}

export interface CodemodeSettingsSectionViewProps<T extends string> {
	section: SettingSectionMeta;
	title: string;
	intro: string;
	benefitsTitle: string;
	benefits: readonly string[];
	costTitle: string;
	costs: readonly string[];
	levelsLabel: string;
	options: readonly CodemodeSettingsSectionOption<T>[];
	value: T;
	onChange: (value: T) => void;
	footnote: string;
}

function BulletList({ title, items }: { title: string; items: readonly string[] }): JSX.Element {
	return (
		<div className="min-w-0 flex-1 basis-0">
			<div className="mb-1 text-[12px] font-medium text-foreground">{title}</div>
			<ul className="space-y-1 text-[12px] leading-relaxed text-muted-foreground">
				{items.map((item) => (
					<li key={item} className="flex gap-1.5">
						<span aria-hidden="true" className="select-none">
							·
						</span>
						<span className="min-w-0">{item}</span>
					</li>
				))}
			</ul>
		</div>
	);
}

/** 实验性功能页的 Codemode 分区：先讲清是什么、好处与代价，再让用户按模型能力选档位。 */
export function CodemodeSettingsSectionView<T extends string>({
	section,
	title,
	intro,
	benefitsTitle,
	benefits,
	costTitle,
	costs,
	levelsLabel,
	options,
	value,
	onChange,
	footnote,
}: CodemodeSettingsSectionViewProps<T>): JSX.Element {
	return (
		<SettingSection section={section} title={title}>
			<div className="space-y-4 px-4 py-3.5">
				<p className="text-[12px] leading-relaxed text-foreground">{intro}</p>
				<div className="flex gap-6">
					<BulletList title={benefitsTitle} items={benefits} />
					<BulletList title={costTitle} items={costs} />
				</div>
				<div role="radiogroup" aria-label={levelsLabel} className="grid grid-cols-3 gap-2">
					{options.map((option) => {
						const selected = option.value === value;
						return (
							<button
								key={option.value}
								type="button"
								role="radio"
								aria-checked={selected}
								onClick={() => {
									if (!selected) onChange(option.value);
								}}
								className={cn(
									"flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
									selected ? "bg-secondary text-foreground" : "bg-muted-foreground/7 text-muted-foreground hover:bg-muted-foreground/12",
								)}
							>
								<span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
									{option.label}
									{selected ? <span aria-hidden="true" className="icon-[mdi--check] size-3.5 text-foreground/70" /> : null}
								</span>
								<span className="text-[12px] leading-relaxed">{option.description}</span>
							</button>
						);
					})}
				</div>
				<p className="text-[11px] leading-relaxed text-muted-foreground">{footnote}</p>
			</div>
		</SettingSection>
	);
}
