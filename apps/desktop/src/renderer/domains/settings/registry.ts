import type { SettingsTab } from "@shared/store/atoms";
import { isAppearanceUiThemeEnabled } from "@/shared/feature-flags";

export type SettingsGroupId = "general" | "ai" | "workspace" | "connectivity" | "system" | "extensions";

export type SettingsGroupLabelKey =
	| "groupGeneral"
	| "groupAi"
	| "groupWorkspace"
	| "groupConnectivity"
	| "groupSystem"
	| "groupExtensions";

export interface SettingsGroupRegistration {
	readonly id: SettingsGroupId;
	readonly labelKey: SettingsGroupLabelKey;
	/** 扩展组渲染在侧栏底部独立区（仅含可展开的「更多选项」），不重复显示折叠组标题。 */
	readonly standalone?: boolean;
}

export const SETTINGS_GROUPS: readonly SettingsGroupRegistration[] = [
	{ id: "general", labelKey: "groupGeneral" },
	{ id: "ai", labelKey: "groupAi" },
	{ id: "workspace", labelKey: "groupWorkspace" },
	{ id: "connectivity", labelKey: "groupConnectivity" },
	{ id: "system", labelKey: "groupSystem" },
	{ id: "extensions", labelKey: "groupExtensions", standalone: true },
] as const;

export type SettingsTabLabelKey =
	| "tabUsage"
	| "tabGeneral"
	| "tabLauncher"
	| "tabAppearance"
	| "tabContext"
	| "tabModels"
	| "tabIm"
	| "tabWebhook"
	| "tabSpaces"
	| "tabArchive"
	| "tabShortcuts"
	| "tabAppshot"
	| "tabEnvironment"
	| "tabStorage"
	| "tabExtensions"
	| "tabKnowledge"
	| "tabPet"
	| "tabPermissions"
	| "tabRemote"
	| "tabSshHosts";

export interface SettingsTabRegistration {
	key: SettingsTab;
	group: SettingsGroupId;
	label: string;
	labelKey: SettingsTabLabelKey;
	icon: string;
	macOnly?: boolean;
	windowsOnly?: boolean;
	/** 侧栏标签显示 BETA 徽标 */
	beta?: boolean;
}

export interface SettingsSectionRegistration {
	id: string;
	tab: SettingsTab;
	title: string;
	titleKey?: string;
	macOnly?: boolean;
	windowsOnly?: boolean;
}

/**
 * 所有一级设置页（按分组顺序排列；`extensions` 固定在最后）。
 * 保持所有既有 `key` 不变，确保 `/settings/$tab` 路由、深链与统计口径 100% 兼容。
 */
export const SETTINGS_TABS: readonly SettingsTabRegistration[] = [
	// 常规
	{ key: "general", group: "general", label: "通用设置", labelKey: "tabGeneral", icon: "icon-[mdi--cog-outline]" },
	{
		key: "appearance",
		group: "general",
		label: "外观",
		labelKey: "tabAppearance",
		icon: "icon-[mdi--palette-outline]",
	},
	{ key: "usage", group: "general", label: "用量", labelKey: "tabUsage", icon: "icon-[solar--chart-2-linear]" },

	// AI 与知识
	{ key: "models", group: "ai", label: "模型配置", labelKey: "tabModels", icon: "icon-[mdi--brain]" },
	{ key: "context", group: "ai", label: "Agent配置", labelKey: "tabContext", icon: "icon-[mdi--robot-outline]" },
	{
		key: "knowledge",
		group: "ai",
		label: "知识库设置",
		labelKey: "tabKnowledge",
		icon: "icon-[mdi--database-outline]",
	},

	// 工作区与交互
	{ key: "spaces", group: "workspace", label: "工作空间", labelKey: "tabSpaces", icon: "icon-[solar--widget-linear]" },
	{ key: "archive", group: "workspace", label: "已归档", labelKey: "tabArchive", icon: "icon-[mdi--archive-outline]" },
	{
		key: "launcher",
		group: "workspace",
		label: "启动器",
		labelKey: "tabLauncher",
		icon: "icon-[solar--rocket-2-linear]",
	},
	{
		key: "shortcuts",
		group: "workspace",
		label: "快捷键",
		labelKey: "tabShortcuts",
		icon: "icon-[mdi--keyboard-outline]",
	},
	{
		key: "appshot",
		group: "workspace",
		label: "应用快照",
		labelKey: "tabAppshot",
		icon: "icon-[mdi--monitor-screenshot]",
		macOnly: true,
	},
	{ key: "pet", group: "workspace", label: "Vetta Vivi", labelKey: "tabPet", icon: "icon-[mdi--paw-outline]" },

	// 连接与集成
	{
		key: "remote",
		group: "connectivity",
		label: "远程连接",
		labelKey: "tabRemote",
		icon: "icon-[solar--smartphone-rotate-angle-linear]",
	},
	{
		key: "sshHosts",
		group: "connectivity",
		label: "SSH 主机",
		labelKey: "tabSshHosts",
		icon: "icon-[solar--server-linear]",
	},
	// MCP 管理已迁至侧栏「扩展 → 连接器」
	{ key: "im", group: "connectivity", label: "Claw", labelKey: "tabIm", icon: "icon-[mdi--message-text-outline]" },
	{ key: "webhook", group: "connectivity", label: "消息推送", labelKey: "tabWebhook", icon: "icon-[mdi--webhook]" },

	// 系统与环境
	{
		key: "environment",
		group: "system",
		label: "环境与网络",
		labelKey: "tabEnvironment",
		icon: "icon-[mdi--package-variant-closed]",
	},
	{
		key: "permissions",
		group: "system",
		label: "安全与权限",
		labelKey: "tabPermissions",
		icon: "icon-[mdi--shield-lock-outline]",
	},
	{
		key: "storage",
		group: "system",
		label: "存储空间",
		labelKey: "tabStorage",
		icon: "icon-[solar--ssd-square-linear]",
	},

	// 扩展（固定排在最后）
	{
		key: "extensions",
		group: "extensions",
		label: "更多选项",
		labelKey: "tabExtensions",
		icon: "icon-[solar--menu-dots-circle-linear]",
	},
] as const;

export const SETTINGS_SECTIONS = [
	{ tab: "usage", id: "usage-overview", title: "概览", titleKey: "section_usage-overview" },
	{ tab: "usage", id: "usage-trend", title: "用量趋势", titleKey: "section_usage-trend" },
	{ tab: "usage", id: "usage-models", title: "模型明细", titleKey: "section_usage-models" },
	{ tab: "usage", id: "usage-heatmap", title: "每日活跃", titleKey: "section_usage-heatmap" },
	{ tab: "general", id: "general-basics", title: "基础", titleKey: "section_general-basics" },
	{ tab: "general", id: "general-notifications", title: "通知", titleKey: "section_general-notifications" },
	{ tab: "general", id: "general-app", title: "应用", titleKey: "section_general-app" },
	{ tab: "general", id: "general-developer", title: "开发者", titleKey: "section_general-developer" },
	{ tab: "launcher", id: "launcher-features", title: "能做什么", titleKey: "section_launcher-features" },
	{ tab: "launcher", id: "launcher-shortcut", title: "快捷键", titleKey: "section_launcher-shortcut" },
	{ tab: "remote", id: "remote-devices", title: "已配对的手机", titleKey: "section_remote-devices" },
	{ tab: "remote", id: "remote-pairing", title: "添加手机", titleKey: "section_remote-pairing" },
	{ tab: "remote", id: "remote-cloud", title: "外网访问", titleKey: "section_remote-cloud" },
	{ tab: "sshHosts", id: "ssh-hosts-list", title: "主机列表", titleKey: "section_ssh-hosts-list" },
	{ tab: "appearance", id: "appearance-mode", title: "外观模式", titleKey: "section_appearance-mode" },
	{ tab: "appearance", id: "appearance-ui-theme", title: "界面主题", titleKey: "section_appearance-ui-theme" },
	{ tab: "appearance", id: "appearance-theme", title: "主题", titleKey: "section_appearance-theme" },
	{ tab: "appearance", id: "appearance-ui-zoom", title: "界面大小", titleKey: "section_appearance-ui-zoom" },
	{
		tab: "appearance",
		id: "appearance-chat-background",
		title: "聊天外观",
		titleKey: "section_appearance-chat-background",
	},
	{ tab: "appearance", id: "appearance-ornament", title: "装饰件", titleKey: "section_appearance-ornament" },
	{ tab: "appearance", id: "appearance-texture", title: "纹理", titleKey: "section_appearance-texture" },
	{ tab: "appearance", id: "appearance-app-icon", title: "应用图标", titleKey: "section_appearance-app-icon" },
	{ tab: "appearance", id: "appearance-language", title: "语言", titleKey: "section_appearance-language" },
	{ tab: "models", id: "models-thinking", title: "思考模式", titleKey: "section_models-thinking" },
	{ tab: "models", id: "models-default", title: "默认模型", titleKey: "section_models-default" },
	{ tab: "models", id: "models-preset-providers", title: "预设服务商", titleKey: "section_models-preset-providers" },
	{ tab: "models", id: "models-providers", title: "服务商", titleKey: "section_models-providers" },
	{ tab: "models", id: "models-transport", title: "OpenAI Responses 传输方式", titleKey: "section_models-transport" },
	{ tab: "mcp", id: "mcp-builtin-list", title: "推荐 MCP", titleKey: "section_mcp-builtin-list" },
	{ tab: "mcp", id: "mcp-builtin-available", title: "可添加的推荐 MCP", titleKey: "section_mcp-builtin-available" },
	{ tab: "mcp", id: "mcp-server-list", title: "自定义 MCP", titleKey: "section_mcp-server-list" },
	{
		tab: "mcp",
		id: "mcp-server-list-builtin",
		title: "已添加的 MCP",
		titleKey: "section_mcp-server-list-builtin",
	},
	{ tab: "mcp", id: "mcp-json", title: "编辑 JSON", titleKey: "section_mcp-json" },
	{ tab: "environment", id: "general-network", title: "网络代理", titleKey: "section_general-network" },
	{ tab: "environment", id: "environment-runtime", title: "运行时", titleKey: "section_environment-runtime" },
	{ tab: "environment", id: "environment-tools", title: "开发工具", titleKey: "section_environment-tools" },
	{ tab: "environment", id: "environment-mirrors", title: "镜像源", titleKey: "section_environment-mirrors" },
	{ tab: "storage", id: "storage-overview", title: "占用概览", titleKey: "section_storage-overview" },
	{ tab: "storage", id: "storage-clean", title: "清理", titleKey: "section_storage-clean" },
	{ tab: "storage", id: "storage-largest", title: "占用最大的对话和项目", titleKey: "section_storage-largest" },
	{ tab: "permissions", id: "permissions-execution", title: "执行安全", titleKey: "section_permissions-execution" },
	{
		tab: "permissions",
		id: "permissions-system",
		title: "系统权限",
		titleKey: "section_permissions-system",
		macOnly: true,
	},
	{ tab: "im", id: "imbridge-basics", title: "基础", titleKey: "section_imbridge-basics" },
	{ tab: "im", id: "imbridge-channels", title: "消息渠道", titleKey: "section_imbridge-channels" },
	{ tab: "im", id: "imbridge-status", title: "状态与日志", titleKey: "section_imbridge-status" },
	{ tab: "im", id: "imbridge-logs", title: "实时日志", titleKey: "section_imbridge-logs" },
	{ tab: "webhook", id: "webhook-channels", title: "渠道列表", titleKey: "section_webhook-channels" },
	{ tab: "shortcuts", id: "shortcuts-global", title: "全局快捷键", titleKey: "section_shortcuts-global" },
	{ tab: "appshot", id: "appshot-gesture", title: "触发快捷键", titleKey: "section_appshot-gesture" },
	{ tab: "appshot", id: "appshot-permissions", title: "权限", titleKey: "section_appshot-permissions" },
	{ tab: "spaces", id: "workspaces", title: "工作空间", titleKey: "section_workspaces" },
	{ tab: "archive", id: "archived-list", title: "归档列表", titleKey: "section_archived-list" },
	{ tab: "context", id: "agent-personalization", title: "个性化", titleKey: "section_agent-personalization" },
	{ tab: "context", id: "agent-images", title: "图片", titleKey: "section_agent-images" },
	{ tab: "context", id: "agent-experimental", title: "扩展功能", titleKey: "section_agent-experimental" },
	{ tab: "context", id: "agent-runtime", title: "运行时", titleKey: "section_agent-runtime" },
	{ tab: "knowledge", id: "knowledge-processing", title: "后台加工", titleKey: "section_knowledge-processing" },
	{ tab: "knowledge", id: "knowledge-actions", title: "手动操作", titleKey: "section_knowledge-actions" },
	{ tab: "pet", id: "pet-display", title: "显示与窗口", titleKey: "section_pet-display" },
	{ tab: "pet", id: "pet-behavior", title: "行为", titleKey: "section_pet-behavior" },
	{ tab: "pet", id: "pet-actions", title: "动作", titleKey: "section_pet-actions" },
	{ tab: "pet", id: "pet-decoration", title: "桌宠装饰", titleKey: "section_pet-decoration" },
	{ tab: "pet", id: "pet-developer", title: "开发调试", titleKey: "section_pet-developer" },
] as const satisfies readonly SettingsSectionRegistration[];

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];
export type RegisteredSettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** 具有独立检索关键词别名的 section 集合，用于设置搜索与全局命令面板复用。 */
export const SETTINGS_SEARCH_KEYWORD_SECTIONS = [
	"usage-overview",
	"usage-trend",
	"usage-models",
	"usage-heatmap",
	"general-basics",
	"general-notifications",
	"general-network",
	"general-app",
	"general-developer",
	"launcher-features",
	"launcher-shortcut",
	"remote-devices",
	"remote-pairing",
	"remote-cloud",
	"ssh-hosts-list",
	"appearance-mode",
	"appearance-theme",
	"appearance-ui-zoom",
	"appearance-chat-background",
	"appearance-ornament",
	"appearance-texture",
	"appearance-app-icon",
	"appearance-language",
	"models-thinking",
	"models-default",
	"models-preset-providers",
	"models-providers",
	"models-transport",
	"environment-runtime",
	"environment-tools",
	"environment-mirrors",
	"storage-overview",
	"storage-clean",
	"storage-largest",
	"permissions-execution",
	"permissions-system",
	"imbridge-basics",
	"imbridge-channels",
	"imbridge-status",
	"imbridge-logs",
	"webhook-channels",
	"shortcuts-global",
	"appshot-gesture",
	"appshot-permissions",
	"workspaces",
	"archived-list",
	"agent-personalization",
	"agent-images",
	"agent-experimental",
	"agent-runtime",
	"knowledge-processing",
	"knowledge-actions",
	"pet-display",
	"pet-behavior",
	"pet-actions",
	"pet-developer",
] as const satisfies readonly SettingsSectionId[];

export type SettingsSearchKeywordSectionId = (typeof SETTINGS_SEARCH_KEYWORD_SECTIONS)[number];
export type SettingsSearchKeywordsKey = `settingsSearchKeywords.${SettingsSearchKeywordSectionId}`;

const KEYWORD_SECTION_SET = new Set<string>(SETTINGS_SEARCH_KEYWORD_SECTIONS);

export function getSettingsSectionKeywordsKey(id: SettingsSectionId): SettingsSearchKeywordsKey | undefined {
	return KEYWORD_SECTION_SET.has(id) ? (`settingsSearchKeywords.${id}` as SettingsSearchKeywordsKey) : undefined;
}

export const SETTINGS_SECTION = Object.fromEntries(SETTINGS_SECTIONS.map((section) => [section.id, section])) as {
	[K in SettingsSectionId]: Extract<RegisteredSettingsSection, { id: K }>;
};

export function getSettingsSections(): readonly SettingsSectionRegistration[] {
	return SETTINGS_SECTIONS;
}

export function getSettingsSectionsByTab(tab: SettingsTab): SettingsSectionRegistration[] {
	return SETTINGS_SECTIONS.filter((section) => section.tab === tab);
}

export function findSettingsSection(id: string): SettingsSectionRegistration | undefined {
	return SETTINGS_SECTIONS.find((section) => section.id === id);
}

export interface SettingsTabVisibilityContext {
	isMac: boolean;
	isWindows: boolean;
}

/** 标签可见性：平台维度的过滤规则集中在此，便于测试与复用。 */
export function filterVisibleSettingsTabs(
	tabs: readonly SettingsTabRegistration[],
	{ isMac, isWindows }: SettingsTabVisibilityContext,
): readonly SettingsTabRegistration[] {
	return tabs.filter((tab) => (!tab.macOnly || isMac) && (!tab.windowsOnly || isWindows));
}

/**
 * 分区可见性单一事实源：供设置搜索、全局命令面板与插件导航共用。
 * 当传入平台上下文时同时过滤平台限定的分区（如 macOS 专属系统权限）。
 */
export function isSettingsSectionVisible(
	section: SettingsSectionRegistration,
	context?: SettingsTabVisibilityContext,
): boolean {
	if (section.id === "appearance-ui-theme") return isAppearanceUiThemeEnabled();
	// 桌宠装饰分区暂隐藏（与 PetSettingsView.showDecorationSection=false 对齐）
	if (section.id === "pet-decoration") return false;
	if (context) {
		if (section.macOnly && !context.isMac) return false;
		if (section.windowsOnly && !context.isWindows) return false;
	}
	return true;
}

export function getSettingsTabGroup(tabKey: SettingsTab): SettingsGroupId | undefined {
	return SETTINGS_TABS.find((tab) => tab.key === tabKey)?.group;
}
