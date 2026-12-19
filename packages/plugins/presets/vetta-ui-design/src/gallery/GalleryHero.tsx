import { useTranslation } from "@vetta-org/plugin-sdk";
import { ButtonGroup, ButtonGroupItem, cn, INPUT_FILL_CLASS, Input } from "@vetta-org/ui";

/**
 * 画廊首页的 Hero：吸顶的标题 + 右上角按钮组，下面是搜索与统计。
 *
 * 首页刻意不再往宿主页头塞控件：一条系统工具栏 + 一块门面是两套语言，用户先看到的
 * 是「设置界面」而不是「作品墙」。「全部设计」列表页反过来——那里没有 Hero，工具栏
 * 仍回到页头（见 GalleryToolbar）。
 *
 * 不做成卡片：Hero 是页面本身的顶部，加了圆角描边就变成「页面里的一个控件」。
 * 不加渐变与插画，控件直接使用 Vetta 自带的输入框与按钮。
 */
export interface GalleryHeroProps {
	loading: boolean;
	busy: boolean;
	keyword: string;
	onKeywordChange: (keyword: string) => void;
	onRefresh: () => void;
	onImport: () => void;
	onCreate: () => void;
}

export function GalleryHero({
	loading,
	busy,
	keyword,
	onKeywordChange,
	onRefresh,
	onImport,
	onCreate,
}: GalleryHeroProps) {
	const { t } = useTranslation();

	return (
		<>
			{/* 吸顶栏标题与按钮组：顶部不留硬背景，靠一层由实到虚的渐变让滚上来的卡片自然消隐。
			    pt-12 让内容落在宿主浮动页头（44px 拖拽区）之下。 */}
			<div className="vetd-gallery-sticky isolate sticky top-0 z-20 -mx-5 px-5 pb-4 pt-12">
				<div
					aria-hidden
					className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-background via-background/95 to-transparent"
				/>
				<div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
					<h1 className="min-w-0 truncate text-[20px] font-semibold leading-tight tracking-tight text-foreground">
						{t("gallery.hero.title")}
					</h1>

					<ButtonGroup variant="glass" className="shrink-0">
						<ButtonGroupItem
							icon={
								<svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
									<path d="M12 5v14M5 12h14" strokeLinecap="round" />
								</svg>
							}
							label={t("gallery.hero.create")}
							onClick={onCreate}
							disabled={busy}
							className="text-primary"
						/>
						<ButtonGroupItem label={t("gallery.action.import")} onClick={onImport} disabled={busy} />
						<ButtonGroupItem
							title={t("gallery.action.refresh")}
							aria-label={t("gallery.action.refresh")}
							onClick={onRefresh}
							disabled={loading}
							icon={
								<svg
									viewBox="0 0 24 24"
									className={`size-4 ${loading ? "animate-spin" : ""}`}
									fill="none"
									stroke="currentColor"
									strokeWidth="2"
									aria-hidden
								>
									<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" strokeLinecap="round" strokeLinejoin="round" />
								</svg>
							}
						/>
					</ButtonGroup>
				</div>
			</div>

			<section className="relative -mx-5 mb-7 px-5 pb-6">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
					<div className="relative w-64">
						<svg
							viewBox="0 0 24 24"
							className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground/40"
							fill="none"
							stroke="currentColor"
							strokeWidth="2"
							aria-hidden
						>
							<circle cx="11" cy="11" r="7" />
							<path d="M20 20l-3.5-3.5" strokeLinecap="round" />
						</svg>
						<Input
							value={keyword}
							onChange={(event) => onKeywordChange(event.target.value)}
							placeholder={t("gallery.search")}
							aria-label={t("gallery.search")}
							className={cn(INPUT_FILL_CLASS, "pl-8 pr-3")}
						/>
					</div>
				</div>
			</section>
		</>
	);
}
