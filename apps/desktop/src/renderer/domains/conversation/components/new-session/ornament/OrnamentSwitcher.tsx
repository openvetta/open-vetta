import { OrnamentPreview } from "@shared/components/ornament/OrnamentPreview";
import { Popover, PopoverAnchor, PopoverBubbleContent } from "@shared/components/ui/popover";
import { useHeroOrnament } from "@shared/hooks/useHeroOrnament";
import { useOrnamentOptions } from "@shared/hooks/useOrnamentOptions";
import { cn } from "@shared/lib/utils";
import type { MouseEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSlotWidth } from "../useSlotWidth";
import { type OrnamentFootprint, VIVI_FOOTPRINT } from "./ornament-layout";

interface OrnamentSwitcherProps {
	/** 装饰件本体。 */
	readonly children: ReactNode;
	/** 当前装饰件占的位置；没挂装饰件时为 null，不留命中区。 */
	readonly footprint: OrnamentFootprint | null;
	readonly onOpenChange: (open: boolean) => void;
	readonly open: boolean;
}

/**
 * 右键装饰件弹出的快速切换气泡。
 *
 * 装饰件本体不接指针事件（爪子和尾巴垂在输入框里，接了会挡住点击），所以另铺一块命中区，
 * 只盖输入框顶边以上、选项行已经为装饰件让出来的那一块。它不写 pointer-events-auto：
 * 命令面板展开时 hero 整块禁用命中，要跟着一起失效，否则会挡住面板。
 */
export function OrnamentSwitcher({ children, footprint, onOpenChange, open }: OrnamentSwitcherProps): JSX.Element {
	const slot = useSlotWidth();
	const hittable = footprint !== null && slot.width !== null && slot.width >= footprint.minSlotWidth;

	const handleContextMenu = (event: MouseEvent): void => {
		event.preventDefault();
		onOpenChange(true);
	};

	return (
		<Popover open={open} onOpenChange={onOpenChange}>
			<div ref={slot.ref} className="pointer-events-none absolute inset-x-0 bottom-0 h-0" />
			{/* 气泡锚在固定宽度上，不随装饰件的宽度变：连着换几个时气泡不会左右跳。 */}
			<PopoverAnchor asChild>
				<div
					className="pointer-events-none absolute -bottom-[60px] h-16"
					style={{ right: VIVI_FOOTPRINT.rightOffset, width: VIVI_FOOTPRINT.width }}
				/>
			</PopoverAnchor>
			{/* 马里奥的砖块按钮盖在命中区上面，右键它要冒泡到这一层才接得住。 */}
			<div className="contents" onContextMenu={handleContextMenu}>
				{hittable ? (
					<div
						// 容器下沿到输入框顶边的距离同各装饰件：hero mb-3 + 选项行 h-7 + 行 mb-4 + 输入栏 pt-1 = 60px。
						className="no-drag absolute -bottom-[60px] z-20 h-[58px]"
						data-testid="ornament-hit-area"
						style={{ right: footprint.rightOffset, width: footprint.width }}
					/>
				) : null}
				{children}
			</div>
			<PopoverBubbleContent
				className="max-w-[360px] p-2 outline-none"
				// 默认会聚焦第一项「无」并描出焦点框，看着像选中了它；焦点先落在气泡上，按 Tab 再进选项。
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
				}}
				surfaceOpacity={0.95}
			>
				<OrnamentChoices />
			</PopoverBubbleContent>
		</Popover>
	);
}

/** 选中后不关气泡：换上去就能看到效果，不满意接着换；点外面或按 Esc 收起。 */
function OrnamentChoices(): JSX.Element {
	const { t } = useTranslation("settings");
	const { setOrnament } = useHeroOrnament();
	const options = useOrnamentOptions();

	return (
		<div aria-label={t("section_appearance-ornament")} className="flex flex-wrap gap-1" role="group">
			{options.map((option) => (
				<button
					key={option.id}
					aria-pressed={option.active}
					className={cn(
						"flex w-20 cursor-pointer flex-col items-center gap-1 rounded-lg px-1 pb-1.5 pt-1 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
						option.active
							? "bg-foreground/10 text-foreground"
							: "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
					)}
					onClick={() => setOrnament(option.id)}
					title={option.hint}
					type="button"
				>
					<span className="block h-12 w-full">
						<OrnamentPreview compact id={option.id} preview={option.preview} />
					</span>
					<span className="w-full truncate text-center text-[11px]">{option.label}</span>
				</button>
			))}
		</div>
	);
}
