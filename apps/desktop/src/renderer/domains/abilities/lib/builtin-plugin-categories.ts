import type { MarketplaceCategory } from "@preload/api";

const DEVELOPMENT = { id: "Development", i18n: { zh: "开发", en: "Development" } };
const DESIGN = { id: "Design", i18n: { zh: "设计", en: "Design" } };
const DOCUMENTS = { id: "Documents", i18n: { zh: "文档", en: "Documents" } };
const PRODUCTIVITY = { id: "Productivity", i18n: { zh: "效率", en: "Productivity" } };
const BROWSER = { id: "Browser", i18n: { zh: "浏览器", en: "Browser" } };

/**
 * 内置插件不在市场目录里，分类只能由客户端给出。规范名必须与社区索引的 `categories.json` 一致，
 * 否则同一个分类会出现两个标签。只列用户会按分类去找的，其余留在「全部」。
 */
const BUILTIN_PLUGIN_CATEGORIES: Record<string, MarketplaceCategory[]> = {
	"vetta-ui-design": [DESIGN],
	"image-gen": [DESIGN],
	"content-creation": [DESIGN],
	git: [DEVELOPMENT],
	scripts: [DEVELOPMENT],
	"office-viewer": [DOCUMENTS],
	"prompt-optimizer": [PRODUCTIVITY],
	browser: [BROWSER],
};

export function getBuiltinPluginCategories(pluginId: string): MarketplaceCategory[] | undefined {
	return Object.hasOwn(BUILTIN_PLUGIN_CATEGORIES, pluginId) ? BUILTIN_PLUGIN_CATEGORIES[pluginId] : undefined;
}
