import { createContext } from "react";

/**
 * 所在界面属于哪个插件，由宿主在渲染插件组件时提供。只在宿主内部使用，不经 SDK 导出，
 * 所以宿主组件可以拿它校验权限。
 */
export const PluginIdentityContext = createContext<string | null>(null);
