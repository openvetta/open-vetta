/**
 * 消息流末尾的「舞台」：正文一次长出一整行，但画面上的总高度由 tail-climb 平滑推进。两者的差（落后量）
 * 在这里抹平——正文底部先收起这么多、慢慢露出，正文后面的一切（「正在回复」、操作栏、页脚）上移同样多。
 * 于是满一屏后标签钉在原处，不满一屏时匀速下移，都不会随每一行跳动。只改 transform 与裁剪，不触发排版。
 */
const LIST_SELECTOR = '[data-message-feed-layout-part="list"]';
const FOOTER_SELECTOR = '[data-message-feed-part="footer"]';
/** 正在增长的正文；同一行里排在它后面的一切一起上移。 */
export const TAIL_CONTENT_ATTRIBUTE = "data-tail-content";

/** 新行从这么高的一段渐变里露出来，不会看到被拦腰切断的字。 */
const FEATHER_PX = 14;

/** 只收底边：宽表格会用负边距探出阅读栏，其余三边放开。 */
function hideBottom(element: HTMLElement, px: number): void {
	// 与 message-feed-fade.css 一致：Windows / Linux 上遮罩拖累滚动帧率，改用硬边裁切。
	if (document.documentElement.dataset.platform === "mac") {
		const feather = Math.min(FEATHER_PX, px);
		element.style.mask = `linear-gradient(to top, transparent ${px}px, black ${px + feather}px) no-clip`;
	} else {
		element.style.clipPath = `inset(-100vh -100vw ${px}px -100vw)`;
	}
}

function showAll(element: HTMLElement): void {
	element.style.removeProperty("mask");
	element.style.removeProperty("clip-path");
}

export interface TailStage {
	readonly apply: (scroller: HTMLElement, lag: number) => void;
	readonly clear: () => void;
}

/**
 * 内容总高度，量最后一块内容的底边：不满一屏时 scrollHeight 恒等于视口高度，满一屏时它又会取整，
 * 标签会随每一行的小数行高抖动。
 */
export function measureExtent(scroller: HTMLElement): number {
	const last = scroller.firstElementChild?.lastElementChild;
	if (!last) return scroller.scrollHeight;
	return last.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top + scroller.scrollTop;
}

export function createTailStage(): TailStage {
	let content: HTMLElement | null = null;
	let shifted: HTMLElement[] = [];

	const clear = () => {
		if (content) showAll(content);
		for (const element of shifted) element.style.removeProperty("transform");
		content = null;
		shifted = [];
	};

	return {
		clear,
		apply(scroller, lag) {
			const row = scroller.querySelector(LIST_SELECTOR)?.lastElementChild;
			const next = lag > 0 ? row?.querySelector<HTMLElement>(`[${TAIL_CONTENT_ATTRIBUTE}]`) : null;
			// 最后一条不是回复（刚发出的消息）时没有可收起的正文，页脚也不能上移去盖住它。
			const offset = next ? Math.min(lag, next.offsetHeight) : 0;
			if (!next || offset <= 0) {
				clear();
				return;
			}
			const targets: HTMLElement[] = [];
			for (let node: Element | null = next; node && node !== row; node = node.parentElement) {
				for (let sibling = node.nextElementSibling; sibling; sibling = sibling.nextElementSibling) {
					if (sibling instanceof HTMLElement) targets.push(sibling);
				}
			}
			const footer = scroller.querySelector<HTMLElement>(FOOTER_SELECTOR);
			if (footer) targets.push(footer);
			if (content && next !== content) showAll(content);
			for (const element of shifted) if (!targets.includes(element)) element.style.removeProperty("transform");
			content = next;
			shifted = targets;
			hideBottom(next, offset);
			for (const element of targets) element.style.transform = `translateY(${-offset}px)`;
		},
	};
}
