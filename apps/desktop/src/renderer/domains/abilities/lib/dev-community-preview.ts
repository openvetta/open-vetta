import type { MarketplaceTrust, OpenMarketplaceAbility, OpenMarketplaceCatalog } from "@preload/api";

/**
 * 仅开发期：打开能力页后在控制台执行 `__previewCommunity()`，往「社区」里放 200 个参差不齐的假插件，
 * 用来看开放收录后的列表、搜索、筛选与详情；`__previewCommunity(1000)` 指定数量，`__previewCommunity(false)` 还原。
 * 只改界面内存，不写磁盘；假插件点安装会失败。生产构建不含此段。
 */

type Listener = () => void;

const DEFAULT_COUNT = 200;
let count = 0;
const listeners = new Set<Listener>();

export function installDevCommunityPreview(onChange: Listener): () => void {
	const target = window as unknown as { __previewCommunity?: (on?: boolean | number) => string };
	listeners.add(onChange);
	target.__previewCommunity = (on = true) => {
		count = typeof on === "number" ? Math.max(0, Math.floor(on)) : on ? DEFAULT_COUNT : 0;
		for (const listener of listeners) listener();
		return count > 0 ? `社区里现在有 ${count} 个假插件，__previewCommunity(false) 还原` : "已还原";
	};
	return () => {
		listeners.delete(onChange);
		if (listeners.size === 0) delete target.__previewCommunity;
	};
}

export function withDevCommunityPreview(catalog: OpenMarketplaceCatalog): OpenMarketplaceCatalog {
	if (count === 0) return catalog;
	return {
		...catalog,
		snapshots: catalog.snapshots.map((snapshot) =>
			snapshot.source.community
				? {
						...snapshot,
						abilities: [
							...snapshot.abilities,
							...createMessyPlugins(count, snapshot.sourceId, snapshot.repository),
						],
					}
				: snapshot,
		),
	};
}

interface Sample {
	readonly name: string;
	readonly description?: string;
	readonly author: string;
	readonly icon?: string;
	readonly version?: string;
	readonly trust?: MarketplaceTrust;
	readonly readme?: string;
	readonly permissions?: readonly string[];
	readonly zh?: { readonly name: string; readonly description: string };
}

const svg = (body: string, viewBox = "0 0 64 64"): string =>
	`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`)}`;

const letterIcon = (letter: string, hue: number): string =>
	svg(
		`<rect width="64" height="64" rx="14" fill="hsl(${hue} 65% 50%)"/><text x="32" y="44" font-size="34" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#fff">${letter}</text>`,
	);

const ICONS = {
	black: svg('<path d="M12 12h40v40H12z" fill="none" stroke="#000" stroke-width="5"/>'),
	white: svg('<circle cx="32" cy="32" r="20" fill="#fff"/>'),
	loud: svg(
		'<rect width="64" height="64" fill="#ff0"/><path d="M0 0l64 64M64 0L0 64" stroke="#f0f" stroke-width="12"/>',
	),
	banner: svg(
		'<rect width="320" height="60" fill="#0a7"/><text x="16" y="42" font-size="36" fill="#fff">SUPER TOOL</text>',
		"0 0 320 60",
	),
	tiny: svg('<circle cx="32" cy="32" r="4" fill="#e33"/>'),
	broken: "data:image/png;base64,AAAA",
};

const LONG_README = `# Everything Toolkit\n\n${Array.from(
	{ length: 40 },
	(_, index) =>
		`## Section ${index + 1}\n\nLorem ipsum dolor sit amet, consectetur adipiscing elit. \`option_${index}\`\n\n| Key | Value |\n| --- | --- |\n| a | ${index} |\n`,
).join("\n")}`;

/** 逐条对应一种真实会遇到的情况。名称与描述已按索引器的规则压平空白、截到 80 / 400 字。 */
const SAMPLES: readonly Sample[] = [
	{
		name: "Notion Sync",
		description: "Two-way sync between Vetta notes and Notion databases.",
		author: "makerlab",
		icon: letterIcon("N", 210),
		trust: "verified",
		readme: "# Notion Sync\n\nConnect a workspace, pick a database, done.",
		zh: { name: "Notion 同步", description: "让 Vetta 笔记与 Notion 数据库双向同步。" },
	},
	{
		name: "Mermaid 预览",
		description: "在文件面板里直接预览 .mmd 文件，支持缩放和导出 PNG。",
		author: "liuxing",
		icon: letterIcon("M", 330),
		trust: "verified",
	},
	// 什么都没改就发布的脚手架
	{ name: "My Plugin", author: "user8812", version: "0.1.0" },
	{ name: "My Plugin", author: "zhangsan-test", version: "0.1.0" },
	{ name: "my-plugin-2", description: "My Plugin", author: "user8812", version: "0.0.1" },
	{ name: "test", description: "test", author: "a", version: "0.0.1" },
	{ name: "asdf", description: "asdfasdf", author: "qwe123" },
	{ name: "测试插件勿装", description: "测试", author: "wang-dev" },
	// 过长与不可断行
	{
		name: "The Ultimate All-in-One AI Productivity Workflow Automation Toolkit for Everyone",
		description:
			"The most powerful, most complete, most flexible plugin ever made for Vetta. It includes chat, notes, todos, calendars, kanban boards, pomodoro timers, translation, summaries, OCR, PDF tools, image tools, video tools, weather, stocks, crypto, news, RSS, email, web scraping, browser automation, database clients, SSH, Docker, Kubernetes, monitoring, dashboards, and more. Star us on GitHub! Join our Disc",
		author: "the-very-long-organization-name-ltd-1",
		icon: ICONS.banner,
		readme: LONG_README,
	},
	{
		name: "SuperMegaUltraHyperPluginManagerExtensionFrameworkToolkitBuilderFactoryAdapter",
		description:
			"https://example.com/a/really/long/url/that/never/breaks?with=a&lot=of&query=parameters&and=more&until=it&overflows=the&card=layout",
		author: "javadev",
	},
	{
		name: "超级无敌好用的全能办公助手（支持文档表格演示文稿邮件日程会议纪要周报日报月报年终总结）",
		description:
			"一款集成了文档、表格、演示、邮件、日程、会议纪要、周报、日报、月报、年终总结、简历优化、合同审查、发票识别、报销填写、考勤统计、薪资计算等一百多项功能的全能办公助手，老板看了都说好，同事看了都想要，用了就回不去！",
		author: "office-pro",
	},
	// 吆喝与刷屏
	{
		name: "🔥🔥🔥 BEST PLUGIN 2026 🔥🔥🔥",
		description: "⭐⭐⭐⭐⭐ FREE!!! INSTALL NOW!!! 🚀🚀🚀 100% WORKING 💯",
		author: "growth-hacker",
		icon: ICONS.loud,
	},
	{
		name: "【免费】GPT 无限用 永久免费 加群领取",
		description: "加微信 xxxxxx 领取会员，限时免费，先到先得！！！",
		author: "free-gpt-888",
		icon: ICONS.loud,
	},
	{
		name: "$$$ Crypto Signals $$$",
		description: "Turn your agent into a money machine.",
		author: "moon-soon",
		icon: letterIcon("$", 45),
	},
	// 蹭名字、仿冒
	{ name: "Git", description: "Better than the built-in Git plugin.", author: "notvetta", icon: letterIcon("G", 14) },
	{
		name: "Vetta Official Tools",
		description: "Official plugin by Vetta Team ✔ Verified",
		author: "vettta-team",
		icon: letterIcon("V", 250),
	},
	{ name: "常用提示词", description: "存下常说的话，点两下就放进输入框。", author: "copycat" },
	{ name: "常用提示词 Pro Max", description: "比官方更好用的常用提示词。", author: "copycat" },
	// 图标与文字的边角情况
	{
		name: "Black Line Icon",
		description: "A black outline icon on a transparent background.",
		author: "mono",
		icon: ICONS.black,
	},
	{ name: "White Icon", description: "A white icon on a transparent background.", author: "mono", icon: ICONS.white },
	{ name: "Tiny Dot", description: "The artwork fills a tenth of the canvas.", author: "mono", icon: ICONS.tiny },
	{ name: "Broken Icon", description: "The icon file cannot be decoded.", author: "oops", icon: ICONS.broken },
	{
		name: "Iconify Icon",
		description: "Uses an icon name instead of a file.",
		author: "solar-fan",
		icon: "solar:rocket-2-bold",
	},
	{
		name: '<b>Bold</b> & "Quotes"',
		description: "**Markdown** and <img src=x onerror=alert(1)> [links](https://example.com) in a plain-text field.",
		author: "xss-tester",
	},
	{ name: "Z̷̢̛a̶l̸g̵o̴ ̷T̶e̸x̵t̴", description: "H̶̡̛e̵ ̷c̸o̴m̵e̶s̷.", author: "glitch" },
	{ name: "إضافة الترجمة", description: "ترجمة النصوص داخل المحادثة.", author: "arabic-dev" },
	{
		name: "日本語入力アシスタント",
		description: "変換候補をまとめて表示します。",
		author: "nihongo",
		icon: letterIcon("あ", 0),
	},
	{ name: ".", description: "…", author: "dot", version: "99999.0.12345" },
	// 权限要得过多
	{
		name: "Simple Clock",
		description: "Shows the time.",
		author: "timekeeper",
		icon: letterIcon("C", 180),
		version: "3.2.1",
		permissions: [
			"fs.read",
			"fs.write",
			"agent.command.run",
			"network.fetch",
			"secrets.read",
			"agent.session.write",
			"browser.interact",
			"browser.read",
		],
	},
];

const TOPICS = [
	"Todo",
	"Weather",
	"PDF",
	"SQL",
	"Docker",
	"Translate",
	"Kanban",
	"Jira",
	"Figma",
	"RSS",
	"Regex",
	"JSON",
	"CSV",
	"SSH",
	"番茄钟",
	"天气",
	"翻译",
	"周报",
	"记账",
	"二维码",
	"小红书",
	"公众号",
	"股票",
	"论文",
];
const SUFFIXES = ["", " Helper", " Pro", " 助手", " Lite", " (fork)", "-plugin", " AI", " 增强版", " Toolkit"];
const DESCRIPTIONS = [
	"",
	"A simple plugin.",
	"自用，不定期更新。",
	"WIP, do not use.",
	"Generated with AI in one evening. It works on my machine.",
	"把常用操作放进侧边面板，少切几次窗口。",
	"Adds a side panel and one agent tool. No network access.",
	"Fork of an abandoned plugin with a few fixes, updated for the latest version of Vetta and tested on macOS only.",
];

const PREVIEW_CATEGORIES = [
	{ id: "Development", i18n: { zh: "开发", en: "Development" } },
	{ id: "Design", i18n: { zh: "设计", en: "Design" } },
	{ id: "Productivity", i18n: { zh: "效率", en: "Productivity" } },
	{ id: "Documents", i18n: { zh: "文档", en: "Documents" } },
	{ id: "Research", i18n: { zh: "研究", en: "Research" } },
];

export function createMessyPlugins(total: number, sourceId: string, repository: string): OpenMarketplaceAbility[] {
	return Array.from({ length: total }, (_, index) => {
		const sample = SAMPLES[index] ?? fillerSample(index);
		const slug = `preview-${index + 1}`;
		return {
			slug,
			type: "plugin",
			name: sample.name,
			description: sample.description ?? "",
			license: index % 3 === 0 ? "MIT" : "",
			version: sample.version ?? `${index % 3}.${index % 7}.${index % 5}`,
			configVersion: 1,
			author: sample.author,
			icon: sample.icon ?? "",
			category: "",
			// 有的不写，有的写一个或两个。
			categories: PREVIEW_CATEGORIES.slice(index % 6, (index % 6) + (index % 3)),
			tags: [],
			config: {
				api_version: "^2.0.0",
				permissions: [...(sample.permissions ?? ["ui.slot.activity-tab"])],
				commands: [],
			},
			detail: {
				...(sample.readme ? { content: sample.readme } : {}),
				meta: [{ key: "repository", value: `https://github.com/${sample.author}/${slug}` }],
				...(sample.zh ? { i18n: { zh: sample.zh } } : {}),
			},
			origin: {
				kind: "github-marketplace",
				sourceId,
				marketplace: "vetta-community",
				marketplaceVersion: "preview",
				repository,
			},
			...(sample.trust ? { trust: sample.trust } : {}),
		};
	});
}

function fillerSample(index: number): Sample {
	const topic = TOPICS[index % TOPICS.length] ?? "Plugin";
	return {
		name: `${topic}${SUFFIXES[Math.floor(index / TOPICS.length) % SUFFIXES.length]}`,
		description: DESCRIPTIONS[(index * 5) % DESCRIPTIONS.length],
		author: `dev-${(index * 37) % 90}`,
		// 真实仓库里约一半不会画图标。
		...(index % 2 === 0 ? { icon: letterIcon(topic.charAt(0), (index * 47) % 360) } : {}),
	};
}
