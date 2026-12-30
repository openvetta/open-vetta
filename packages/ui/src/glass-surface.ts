import { cn } from "./utils";

/** 见 `ButtonGroup` 顶部的外观说明；`GlassButton` 用同一套。 */
export type GlassSurfaceVariant = "glass" | "flat" | "ghost";

/**
 * 按钮组与玻璃按钮共用的底：两者并排时必须是同一块材质，所以只在这里定义。
 * `elevated` 为 false 时去掉外投影、只留内侧亮边：投影向外扩散 32px，放在会裁剪的容器（如横向滚动条）里会被切出直角。
 */
export function glassSurfaceClass(variant: GlassSurfaceVariant, blur: boolean, elevated = true): string {
	return cn(
		"shadow-none",
		variant !== "ghost" && "bg-foreground/[0.06] dark:bg-white/[0.08]",
		variant === "glass" &&
			!elevated &&
			"dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),inset_0_-1px_0_rgb(255_255_255/0.05),inset_0_0_20px_rgb(255_255_255/0.03)]",
		variant === "glass" &&
			elevated &&
			"dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.12),inset_0_-1px_0_rgb(255_255_255/0.05),inset_0_0_20px_rgb(255_255_255/0.03),0_8px_32px_rgb(0_0_0/0.18)]",
		variant === "glass" && blur && "backdrop-blur-md backdrop-saturate-150",
	);
}
