import type { MarketplaceCategory } from "@preload/api";
import { cn } from "@vetta-org/ui";
import { type KeyboardEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import { resolveCategoryLabel } from "../lib/ability-presentation";

/** 能力列表的分类标签栏；放不下时横向滚动。 */
export function AbilityCategoryTabs({
	categories,
	value,
	onChange,
}: {
	categories: MarketplaceCategory[];
	/** null 为全部。 */
	value: string | null;
	onChange: (category: string | null) => void;
}): JSX.Element {
	const { t, i18n } = useTranslation("abilities");
	const listRef = useRef<HTMLDivElement>(null);
	const tabs = [
		{ id: null, label: t("category.all") },
		...categories.map((category) => ({
			id: category.id,
			label: resolveCategoryLabel(category.id, category.i18n, i18n.language),
		})),
	];

	const moveFocus = (event: KeyboardEvent) => {
		const current = tabs.findIndex((tab) => tab.id === value);
		const last = tabs.length - 1;
		const next = {
			ArrowRight: current === last ? 0 : current + 1,
			ArrowLeft: current === 0 ? last : current - 1,
			Home: 0,
			End: last,
		}[event.key];
		const tab = next === undefined ? undefined : tabs[next];
		if (next === undefined || !tab) return;
		event.preventDefault();
		onChange(tab.id);
		listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
	};

	return (
		<div
			ref={listRef}
			role="tablist"
			aria-label={t("category.label")}
			onKeyDown={moveFocus}
			className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto"
		>
			{tabs.map(({ id, label }) => {
				const active = id === value;
				return (
					<button
						key={id ?? ""}
						type="button"
						role="tab"
						aria-selected={active}
						tabIndex={active ? 0 : -1}
						onClick={(event) => {
							onChange(id);
							// 露出一半的标签点了之后要完整可见。
							event.currentTarget.scrollIntoView?.({ block: "nearest", inline: "nearest" });
						}}
						className={cn(
							"shrink-0 cursor-pointer rounded-md px-3 py-1 text-[13px] outline-none transition-colors focus-visible:bg-foreground/[0.1]",
							active
								? "bg-foreground/[0.07] font-medium text-foreground"
								: "text-muted-foreground/70 hover:text-foreground",
						)}
					>
						{label}
					</button>
				);
			})}
		</div>
	);
}
