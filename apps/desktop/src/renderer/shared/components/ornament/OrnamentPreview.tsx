import { PixelMarioBlocks } from "@shared/components/mario/PixelMarioBlocks";
import type { OrnamentOption } from "@shared/hooks/useOrnamentOptions";
import { cn } from "@shared/lib/utils";

/**
 * 装饰件预览：一枚 1:1 的方格，装饰件居中摆着，别的什么都不画。
 *
 * 早先这里画的是迷你新会话页（文字骨架 + 输入框），想表达「它会出现在哪儿」，
 * 但四张卡并排时骨架线比装饰件本身还抢眼，反而看不清挑的是什么。位置信息交给
 * 上方那句说明，方格只管把东西呈清楚。
 */
export function OrnamentPreview({
	compact = false,
	id,
	preview,
}: Pick<OrnamentOption, "id" | "preview"> & {
	/** 小缩略图尺寸，给新会话页的右键切换气泡用。 */
	compact?: boolean;
}): JSX.Element {
	return (
		<div className="flex h-full w-full items-center justify-center">
			{preview ? (
				<img
					alt=""
					className={cn(
						"pointer-events-none h-auto select-none object-contain",
						compact ? "max-h-full w-16" : "max-h-[80%] w-24",
					)}
					draggable={false}
					src={preview}
				/>
			) : id === "mario" ? (
				// 马里奥的砖块是画出来的，没有静帧；预览里直接把蘑菇顶出来，一眼看得出这块能顶。
				// 顶出来的蘑菇整个探到砖块上方，方格里按砖块居中会偏上，往下补半个蘑菇的高度。
				<PixelMarioBlocks
					unit={compact ? 1.25 : 2.25}
					popped
					className={cn("pointer-events-none", compact ? "translate-y-[10px]" : "translate-y-[19px]")}
				/>
			) : (
				// 「无」：用虚线圈标出这块空着的位置，而不是留一片看不出所以然的空白。
				// border 那档灰在浅色下几乎糊进卡片底色里，改用 muted-foreground 并加粗到 2px，
				// 圈里再补一枚斜杠，深浅两套主题下都一眼看得出这项是「空着」。
				<span
					className={cn(
						"flex items-center justify-center rounded-full border-2 border-dashed border-muted-foreground/50",
						compact ? "h-8 w-8" : "h-12 w-12",
					)}
				>
					<span className="icon-[mdi--close] h-5 w-5 text-muted-foreground/60" />
				</span>
			)}
		</div>
	);
}
