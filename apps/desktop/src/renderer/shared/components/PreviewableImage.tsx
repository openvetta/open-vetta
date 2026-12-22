import { cn } from "@shared/lib/utils";
import { filePreviewAtom } from "@shared/store/atoms";
import { useSetAtom } from "jotai";
import type { ComponentPropsWithoutRef } from "react";
import { imagePreviewItem } from "../lib/image-preview";

export interface PreviewableImageProps
	extends Omit<ComponentPropsWithoutRef<"img">, "src" | "alt" | "className"> {
	readonly src: string;
	readonly alt: string;
	/** 预览里显示的文件名；默认从图片地址或 alt 推导。 */
	readonly previewName?: string;
	/** 外层点击容器的 class（尺寸、圆角、间距等）。 */
	readonly className?: string;
	/** img 自身 class。 */
	readonly imageClassName?: string;
}

/**
 * 点击即可在全局图片灯箱里预览的图片容器。
 * 预览走与更新公告配图相同的 filePreviewAtom；任何需要「图 + 点击放大」的地方都可以复用。
 */
export function PreviewableImage({
	src,
	alt,
	previewName,
	className,
	imageClassName,
	...imgProps
}: PreviewableImageProps): JSX.Element {
	const setFilePreview = useSetAtom(filePreviewAtom);
	return (
		<button
			type="button"
			aria-label={alt || previewName || undefined}
			onClick={() => setFilePreview(imagePreviewItem(src, previewName ?? alt, previewName))}
			className={cn(
				"group block cursor-zoom-in overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
				className,
			)}
		>
			<img
				src={src}
				alt={alt}
				draggable={false}
				className={cn(
					"block select-none transition-transform duration-200 group-hover:scale-[1.015]",
					imageClassName,
				)}
				{...imgProps}
			/>
		</button>
	);
}
