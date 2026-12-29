// 应用图标（设置 → 外观 → 应用图标）。主进程持久化并应用，renderer 只读写同一个 id。

/**
 * 可选图标，按风格分组，设置页按这个顺序由内向外排：
 * - picks：default 是出厂图标（黑底像素故障 V），其余是同一批 logo 方案；
 * - classic：droplet 是上一版出厂的蓝底眼镜水滴，red / black / light 是它的红、黑、浅色底版，
 *   dark 是深色底的小圆脸，binary 是二进制背景版；
 * - animals：ermine 是旧版出厂的白鼬，router … translator 是黑底毛绒动物头像（柯基、猫头鹰、狐狸等）；
 * - pixel：场景像素白鼬。
 * 图片在 build/app-icons/<id>.png。
 */
export const APP_ICON_GROUPS = [
	{ id: "picks", icons: ["default", "penguin", "mini", "strap", "rabbit", "prompt", "block"] },
	{ id: "classic", icons: ["droplet", "red", "black", "light", "dark", "binary"] },
	{
		id: "animals",
		icons: [
			"ermine",
			"router",
			"researcher",
			"architect",
			"executor",
			"auditor",
			"optimizer",
			"synthesizer",
			"translator",
		],
	},
	{
		id: "pixel",
		icons: ["coding", "design", "work", "study", "read", "game", "sport", "cook", "travel", "sleep"],
	},
] as const;

export type AppIconId = (typeof APP_ICON_GROUPS)[number]["icons"][number];

export const APP_ICON_IDS: readonly AppIconId[] = APP_ICON_GROUPS.flatMap((group) => group.icons);

export const APP_ICON_DEFAULT: AppIconId = "default";

export function isAppIconId(value: unknown): value is AppIconId {
	return typeof value === "string" && (APP_ICON_IDS as readonly string[]).includes(value);
}

/** 未知或缺失的值回落默认，兼容将来删减图标后的旧配置。 */
export function normalizeAppIconId(value: unknown): AppIconId {
	return isAppIconId(value) ? value : APP_ICON_DEFAULT;
}

/** 插件随包图标写成 `<插件 id>/<图标 id>`；内置 id 不含 `/`。 */
export type PluginAppIconId = `${string}/${string}`;
/** 用户的选择。插件停用后选择照旧留着，只是先画默认图标，重新启用就恢复。 */
export type AppIconChoice = AppIconId | PluginAppIconId;

// 会拼进文件路径：两段都必须以字母或数字开头，`..` 进不来。与插件清单的 id 规则一致。
const PLUGIN_APP_ICON_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._-]{0,63}$/u;

export function isPluginAppIconId(value: unknown): value is PluginAppIconId {
	return typeof value === "string" && PLUGIN_APP_ICON_PATTERN.test(value);
}

export function normalizeAppIconChoice(value: unknown): AppIconChoice {
	return isPluginAppIconId(value) ? value : normalizeAppIconId(value);
}
