import type { LaunchTipsDefinition } from "./types";

/**
 * 启动提示注册表：每个版本最多一组，升级后首次启动按版本区间取最新一组展示。
 * 新版本要加提示时在这里追加一条，每一屏直接写 React 组件（版式可用 LaunchTipSlideLayout）。
 * 留空时不弹窗，「关于 Vetta」里的重播入口也不显示。
 */
export const LAUNCH_TIPS: readonly LaunchTipsDefinition[] = [];
