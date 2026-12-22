import { motion } from "motion/react";
import { VIVI_FOOTPRINT } from "../ornament-layout";
import type { OrnamentProps } from "../ornament-registry";
import { useOrnamentSlot } from "../useOrnamentSlot";

/**
 * 两张素材宽高相同（128px 宽时高约 72px），但身体底缘在图里的高度不同，所以各配一档下探：
 *
 * - 经典：身体底缘离图底约 29px，图底要沉到容器底之下 15px。
 * - 冬季：圣诞帽占去顶部，身体底缘离图底约 16px；同样的位置是沉 2px，再抬 3px 让它趴在积雪上。
 *
 * 换素材时要按新图的身体底缘重算。
 */
const CLASSIC = { src: "./new-session/vivi.webp", offsetClassName: "-bottom-[15px]" } as const;
const WINTER = { src: "./new-session/vivi-winter.webp", offsetClassName: "bottom-px" } as const;

/** 经典 Vivi。 */
export function ViviOrnament(props: OrnamentProps): JSX.Element {
	return <ViviFigure {...props} {...CLASSIC} />;
}

/** 冬季 Vivi：戴圣诞帽；输入框上的积雪与冰霜由 WinterComposerDecor 画。 */
export function ViviWinterOrnament(props: OrnamentProps): JSX.Element {
	return <ViviFigure {...props} {...WINTER} />;
}

/**
 * Vivi：一张静态图，趴在输入框顶边上，前爪和尾巴垂过边沿。
 *
 * 不再播动画、也不给隐藏按钮：不想要就在「设置 - 外观 - 装饰件」里选「无」。
 */
function ViviFigure({
	mounted,
	offsetClassName,
	src,
}: OrnamentProps & { readonly offsetClassName: string; readonly src: string }): JSX.Element {
	// 页面被压窄（窗口小、活动面板/侧边栏展开）时插槽放不下素材，整块 Vivi 不渲染。
	const slot = useOrnamentSlot();

	return (
		<motion.div
			initial={{ opacity: 0 }}
			animate={{ opacity: mounted ? 1 : 0 }}
			transition={{ duration: 0.5, delay: 0.2 }}
			// 锚在 hero 根节点上、往下越过「hero mb-3(12) + 选项行 h-7(28) + 行 mb-4(16)」共 56px，
			// 再往下 19px 到容器底 → 75px。选项行尺寸变了要同步这里。
			className="pointer-events-none absolute inset-x-0 -bottom-[75px] z-30 h-20 select-none"
			ref={slot.ref}
		>
			{slot.visible ? (
				<img
					alt=""
					// 尺寸与右缩进取自 VIVI_FOOTPRINT：选项行要靠同一组数字预留避让宽度。
					className={`pointer-events-none absolute h-auto ${offsetClassName}`}
					data-testid="vivi-ornament"
					draggable={false}
					src={src}
					style={{ right: VIVI_FOOTPRINT.rightOffset, width: VIVI_FOOTPRINT.width }}
				/>
			) : null}
		</motion.div>
	);
}
