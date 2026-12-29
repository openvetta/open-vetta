/** 首次打开启动器与切换明暗的压测页，由 overlay-theme.bench.mjs 构建并驱动；会话、侧边栏沿用拖动面板压测的合成页面。 */
import { CommandMenu } from "@domains/command-menu/components/CommandMenu";
import { useThemeController } from "@shared/hooks/useTheme";
import { commandMenuOpenAtom, projectsAtom, resolvedThemeAtom, themeModeAtom } from "@shared/store/atoms";
import { applyInitialTheme, applyTheme, withThemeTransition } from "@shared/theme/apply";
import { getDefaultStore } from "jotai";
import { ResizePage, startFrames, stopFrames } from "./panel-resize.bench.tsx";
import { mount as mountBase } from "./swarm-render.bench.tsx";

const store = getDefaultStore();
const openSession = async (): Promise<void> => {};

function OverlayPage() {
	useThemeController();
	return (
		<>
			<ResizePage />
			<CommandMenu onOpenSession={openSession} />
		</>
	);
}

/** 真实应用里主进程收到新模式会翻转 nativeTheme，页面的 prefers-color-scheme 随之变化；由驱动脚本代劳。 */
declare global {
	interface Window {
		flipNative(mode: string): Promise<void>;
	}
}
const nativeTheme = {
	// 跨进程加上系统换肤，翻转传回页面大约要这么久。
	set: (mode: string) => new Promise((done) => setTimeout(done, 120)).then(() => window.flipNative(mode)),
	getNative: async () => ({ shouldUseDarkColors: matchMedia("(prefers-color-scheme: dark)").matches }),
};

export async function mount(options: { swarm: boolean }): Promise<void> {
	const host = window.vetta;
	window.vetta = new Proxy(host, {
		get: (target, key) =>
			key === "theme"
				? new Proxy(target.theme, { get: (theme, name) => Reflect.get(nativeTheme, name) ?? Reflect.get(theme, name) })
				: Reflect.get(target, key),
	});
	applyInitialTheme();
	store.set(
		projectsAtom,
		Array.from({ length: 24 }, (_, index) => ({ cwd: `/project-${index}`, name: `示例项目 ${index + 1}` })) as never,
	);
	await mountBase(options, OverlayPage);
}

export const openMenu = (open: boolean): void => store.set(commandMenuOpenAtom, open);

/** 圆形揭示播放期间的帧间隔：揭示开始前的那一下停顿画面是静止的，不算在内。 */
let revealGaps: number[] = [];
function recordReveal(): void {
	revealGaps = [];
	let last = 0;
	let frames = 0;
	const end = performance.now() + 1500;
	const tick = (now: number): void => {
		const revealing = document
			.getAnimations()
			.some(({ effect }) => effect instanceof KeyframeEffect && effect.pseudoElement === "::view-transition-new(root)");
		// 第一帧的间隔是揭示开始前的停顿，从第二帧起才算播放。
		if (revealing) frames++;
		if (revealing && frames > 2) revealGaps.push(now - last);
		last = now;
		if (now < end) requestAnimationFrame(tick);
	};
	requestAnimationFrame(tick);
}
export const revealStats = () => ({
	revealMax: Math.max(0, ...revealGaps),
	dropped: revealGaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap / (1000 / 60)) - 1), 0),
});

/** 与 useTheme 的 setMode 同一条写入路径。 */
export function switchMode(mode: "light" | "dark"): void {
	localStorage.setItem("vetta-theme", mode);
	recordReveal();
	withThemeTransition(
		() => {
			store.set(themeModeAtom, mode);
			store.set(resolvedThemeAtom, mode);
			applyTheme(mode, "default");
		},
		{ x: 80, y: 820 },
	);
}
export { startFrames, stopFrames };
