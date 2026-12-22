import { motion } from "motion/react";
import { cn } from "@shared/lib/utils";
import { useThemeComponent } from "@vetta-org/theme-sdk";
import type { NewSessionHeroProps } from "@vetta-org/theme-ui";
import { easeOut } from "./constants";
import { GithubStarHeroLink } from "./GithubStarHeroLink";
import { HeroOrnamentSlot } from "./ornament/HeroOrnamentSlot";

interface NewSessionHeroHostProps {
	avatarAutoplay: boolean;
	greetingTitle: string;
	mounted: boolean;
	subtitle: string;
}

/** Host 入口：解析主题 override，补齐 i18n labels 后交给 public props contract。 */
export function NewSessionHero({
	avatarAutoplay,
	greetingTitle,
	mounted,
	subtitle,
}: NewSessionHeroHostProps): JSX.Element {
	const ThemedHero = useThemeComponent("chat.newSessionHero", DefaultNewSessionHero);

	return (
		<ThemedHero
			avatarAutoplay={avatarAutoplay}
			greetingTitle={greetingTitle}
			mounted={mounted}
			subtitle={subtitle}
			subtitleTrailing={<GithubStarHeroLink />}
		/>
	);
}

export function DefaultNewSessionHero({
	avatarAutoplay,
	className,
	greetingTitle,
	mounted,
	subtitle,
	subtitleTrailing,
	...props
}: NewSessionHeroProps): JSX.Element {
	return (
		<div className={cn("relative mb-3 flex w-full max-w-2xl flex-col items-start", className)} {...props}>
			<motion.div
				initial={{ opacity: 0, y: 12 }}
				animate={{ opacity: mounted ? 1 : 0, y: mounted ? 0 : 12 }}
				transition={{ duration: 0.5, ease: easeOut }}
				className="flex w-full flex-col items-start"
			>
				{/* 标题块：问候语 + 副标题（装饰件改为绝对定位，见下） */}
				<div className="flex w-full min-w-0 flex-col">
					<h1 className="min-w-0 truncate bg-gradient-to-br from-foreground via-foreground to-foreground/70 bg-clip-text text-[24px] font-semibold tracking-[-0.02em] text-transparent">
						{greetingTitle}
					</h1>
					{/* 描述限宽到七成、超出换行：右侧装饰件是绝对定位的，单行长文案会直接压到它身上。 */}
					<p className="mt-1 line-clamp-3 max-w-[70%] break-words text-[12px] leading-[1.6] text-muted-foreground/70">
						{subtitle}
						{subtitleTrailing && <> {subtitleTrailing}</>}
					</p>
				</div>
			</motion.div>

			{/* 装饰件脱离文档流下移，视觉上趴在输入栏顶边上；挂谁由「设置 - 外观 - 装饰件」决定 */}
			<HeroOrnamentSlot autoplay={avatarAutoplay} mounted={mounted} />
		</div>
	);
}
