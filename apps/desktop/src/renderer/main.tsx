import { AppBootLoadingView } from "@vetta-org/theme-ui/app-boot";
import { createRoot } from "react-dom/client";
import { preloadStartupPage } from "./root-layout/preload-startup-page";
import { resetStartupLocationOnLaunch } from "./root-layout/startup-location";
import { waitForCommittedPaint } from "./shared/lib/committed-paint";
import { installHairlineVariable } from "./shared/lib/hairline";
import { installInactiveWindowAnimationPause } from "./shared/lib/inactive-window-animations";
import { installLiveAnimations } from "./shared/lib/live-animations";
import { applyPlatformAttribute } from "./shared/lib/platform";
import { installFormulaCopy } from "./shared/lib/formula-selection";
import { installScopedSelectAll } from "./shared/lib/scoped-select-all";
import { installStreamingMotionAb } from "./shared/lib/streaming-motion-ab";
import { installWindowResizeGuard } from "./shared/lib/window-resize";
import { applyInitialTheme } from "./shared/theme/apply";
import { applyInitialUserBubbleAppearance } from "./shared/theme/user-bubble-appearance";
import { initializeViteHmrDiagnostics } from "./diagnostics/vite-hmr-diagnostics";
import "./styles.css";

initializeViteHmrDiagnostics();

// 在首个 React 节点挂载前同步恢复持久化主题与光标，保证窗口首次可见时已使用实际设计令牌。
applyPlatformAttribute();
applyInitialTheme();
applyInitialUserBubbleAppearance();
// 页面缩放到非整数倍时，让需要和边框对齐的拼接处用真实的发丝线宽（见 hairline.ts）。
installHairlineVariable();
// 窗口不在前台时停掉无限循环的动画：毛玻璃窗口每出一帧都很贵，没人看的时候不该为它付费。
installInactiveWindowAnimationPause();
// 「进行中」指示器的呼吸/波纹由这里统一挂 steps(16) 合成器动画并锁同一相位：整页每秒最多多出 10 帧。
if (import.meta.env.DEV) installStreamingMotionAb();
installLiveAnimations();
// ⌘A 只全选点过的那块内容，不像网页那样把整页文字一次选上。
installScopedSelectAll();
installFormulaCopy();
// 拖拽窗口外框缩放期间挂上 data-window-resizing，暂停整屏蒙版、过渡动画与重排，提升跟手度。
installWindowResizeGuard();

const rootElement = document.getElementById("root");
if (!rootElement) {
	throw new Error("Missing root element");
}

const root = createRoot(rootElement);
const appReadyPromise = window.vetta.appLifecycle.whenReady();

root.render(<AppBootLoadingView />);

// 两帧后再通知主进程显示窗口，确保主题变量与 theme-ui 启动骨架已经完成绘制。
// 隐藏窗口不出帧：后台任务唤醒已回收的 renderer 时不能等帧，否则应用永远不挂载。
const bootPaintedPromise = waitForCommittedPaint({ timeoutMs: null }).then(() => {
	window.vetta.appLifecycle.reportRendererBootPainted();
});
// 必须早于 renderApp：其中的会话 atom 在模块加载时就读取待恢复记录。
resetStartupLocationOnLaunch(window.vetta.appLifecycle.launchId);
const renderAppPromise = import("./renderApp");
void preloadStartupPage(window.location.hash);

void Promise.all([appReadyPromise, bootPaintedPromise, renderAppPromise])
	.then(([, , { renderApp }]) => {
		renderApp(root);
	})
	.catch((error: unknown) => {
		console.error("Failed to initialize renderer", error);
	});
