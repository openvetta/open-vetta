import { useHeroOrnament } from "@shared/hooks/useHeroOrnament";
import { WINTER_SNOW_URL } from "@shared/theme/ornament";

const FROST_DARK_URL = "./new-session/winter-frost-dark.webp";
const FROST_LIGHT_URL = "./new-session/winter-frost-light.webp";

/** 冰霜贴图朝右上角生长；左下角复用同一张，转 180° 并缩小。 */
const FROST_CORNERS = ["right-0 top-0 w-[260px]", "bottom-0 left-0 w-[150px] rotate-180"] as const;

/**
 * 冬季装饰件在输入框卡片上的部分：顶边一层积雪，右上与左下两角结霜。
 *
 * 只由新会话页挂进输入框卡片，会话页不传就没有。挂在卡片内部而不是跟着 Vivi 从 hero 往下
 * 偏移，是因为积雪和冰霜必须贴死卡片的边角，卡片长高、位移时也要跟着走。
 *
 * 积雪的颗粒和毛边直接烘在 2x 贴图里（按最宽 672px 出图，窄了只会缩小），不用 SVG 滤镜实时算。
 * 全部是静态图：不加动画、滤镜、mask 或 will-change，画完一次就不再重绘。
 */
export function WinterComposerDecor({ topConnected }: { readonly topConnected: boolean }): JSX.Element | null {
	const { ornament } = useHeroOrnament();
	// 命令区从卡片顶边往上长出来时，卡片与面板连成一块：积雪会横在接缝上，冰霜也只剩半截，整套都不画。
	if (topConnected) return null;
	if (ornament.kind !== "builtin" || ornament.id !== "vivi-winter") return null;

	return (
		<div
			aria-hidden="true"
			className="pointer-events-none absolute inset-0 z-[2] select-none rounded-[inherit]"
			data-testid="winter-composer-decor"
		>
			<img
				alt=""
				// 图高 18px，雪底在 14px 处，余下 4px 是两端顺着 20px 圆角垂下去的尖；左右各外扩 1px 盖住边框。
				className="absolute -left-px bottom-[calc(100%-4px)] h-[18px] w-[calc(100%+2px)] max-w-none"
				data-testid="winter-snow"
				draggable={false}
				src={WINTER_SNOW_URL}
			/>
			<div className="absolute inset-0 overflow-hidden rounded-[inherit]">
				{FROST_CORNERS.map((corner) => (
					<div key={corner} className={`absolute ${corner}`}>
						<img alt="" className="block h-auto w-full dark:hidden" draggable={false} src={FROST_LIGHT_URL} />
						<img alt="" className="hidden h-auto w-full dark:block" draggable={false} src={FROST_DARK_URL} />
					</div>
				))}
			</div>
		</div>
	);
}
