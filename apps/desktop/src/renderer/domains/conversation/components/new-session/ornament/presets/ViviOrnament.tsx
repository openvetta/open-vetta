import { motion } from "motion/react";
import { VIVI_FOOTPRINT } from "../ornament-layout";
import type { OrnamentProps } from "../ornament-registry";
import { useOrnamentSlot } from "../useOrnamentSlot";

const VIVI_IMAGE_URL = "./new-session/vivi.webp";

/**
 * Vivi：一张静态图，趴在输入框顶边上，前爪和尾巴垂过边沿。
 *
 * 不再播动画、也不给隐藏按钮：不想要就在「设置 - 外观 - 装饰件」里选「无」。
 */
export function ViviOrnament({ mounted }: OrnamentProps): JSX.Element {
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
					// 图宽 128px 时高约 72px，圣诞帽占去顶部，身体底缘在顶下约 56px、离图底约 16px：
					// 图底抬高 3px 时身体底缘正好算在输入框顶边（容器底之上 19px），但毛边的半透明
					// 让它看着悬空，再多压 5px → 图底往下 2px。换素材时要按新图的身体底缘重算。
					// 尺寸与右缩进取自 VIVI_FOOTPRINT：选项行要靠同一组数字预留避让宽度。
					className="pointer-events-none absolute -bottom-[2px] h-auto"
					data-testid="vivi-ornament"
					draggable={false}
					src={VIVI_IMAGE_URL}
					style={{ right: VIVI_FOOTPRINT.rightOffset, width: VIVI_FOOTPRINT.width }}
				/>
			) : null}
		</motion.div>
	);
}
