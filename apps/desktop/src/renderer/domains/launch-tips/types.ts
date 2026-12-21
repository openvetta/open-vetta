import type { ComponentType } from "react";

/** strong：跳过前需要用户二次确认；normal：跳过直接关闭。 */
export type LaunchTipsLevel = "strong" | "normal";

export interface LaunchTipSlide {
	readonly id: string;
	/** 每一屏可以由任意 React 组件呈现。 */
	readonly component: ComponentType;
}

export interface LaunchTipsDefinition {
	/** 从这一版本开始，升级后首次启动会展示。 */
	readonly version: string;
	readonly level: LaunchTipsLevel;
	readonly slides: readonly LaunchTipSlide[];
}
