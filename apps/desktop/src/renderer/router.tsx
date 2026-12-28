import { createRootRoute, createRoute, createRouter, createHashHistory, redirect } from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { InitialRoutePaint } from "./root-layout/InitialRoutePaint";
import { lazyRoutePage } from "./root-layout/lazy-route-page";
import { RouteContentLoadingView } from "@vetta-org/theme-ui/app/RouteContentLoadingView";
import { RootLayout } from "./App";
import {
	loadAbilitiesPage,
	loadAutomationPage,
	loadBatchTasksPage,
	loadChatPage,
	loadKnowledgeBasePage,
	loadNewSessionPage,
	loadPluginWorkspaceViewRoute,
	loadSettingsPage,
} from "./route-page-loaders";
import { isWorkspaceViewParams } from "./domains/plugins/runtime/workspace-view-registry";
import { RouteErrorPage } from "./shared/components/RouteErrorPage";

import {
	PLUGIN_HOSTED_ROUTE_PATH,
	THEME_HOSTED_ROUTE_PATH,
} from "./shared/hosted-routes/hosted-route-descriptors";

function RouteErrorWithPaint(props: ErrorComponentProps): JSX.Element {
	return <><RouteErrorPage {...props} /><InitialRoutePaint /></>;
}

const ChatPage = lazyRoutePage(loadChatPage);
const NewSessionPage = lazyRoutePage(loadNewSessionPage);
const SessionViewerPage = lazyRoutePage(async () => ({
	default: (await import("./domains/conversation/components/SessionViewerPage")).SessionViewerPage,
}));
const AutomationPage = lazyRoutePage(loadAutomationPage);
const BatchTasksPage = lazyRoutePage(loadBatchTasksPage);
const AbilitiesPage = lazyRoutePage(loadAbilitiesPage);
const SettingsPage = lazyRoutePage(loadSettingsPage);
const ProjectDetailPage = lazyRoutePage(async () => ({
	default: (await import("./domains/project/components/ProjectDetailPage")).ProjectDetailPage,
}));
const KnowledgeBasePage = lazyRoutePage(loadKnowledgeBasePage);
const KnowledgeBaseListPage = lazyRoutePage(async () => ({
	default: (await import("./domains/knowledge-base/components/KnowledgeBaseListPage")).KnowledgeBaseListPage,
}));
const PluginWorkspaceViewRoute = lazyRoutePage(loadPluginWorkspaceViewRoute);
const ThemePageRoute = lazyRoutePage(async () => ({
	default: (await import("./shared/theme/pages/ThemePageRoute")).ThemePageRoute,
}));

const rootRoute = createRootRoute({
	component: RootLayout,
});

const indexRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/",
	component: ChatPage,
});

/** 设置 / 自动化 / 批量任务不显示切页骨架：pending 期间留空白，内容就绪后直出。 */
const NoPendingComponent = (): null => null;

const automationRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/automation",
	component: AutomationPage,
	pendingComponent: NoPendingComponent,
});

const batchTasksRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/batch-tasks",
	component: BatchTasksPage,
	pendingComponent: NoPendingComponent,
});

/**
 * 能力详情是页内右侧抽屉，由来源感知的 `?detail=<catalog-id>` 驱动（返回键即关闭）。
 * `?q=` 是外部深链带进来的搜索词初值，`?scope=` 是落地时选中的分区（Command Menu
 * 用它把「已装能力」送进「我的」而不是「发现」）。两者只作为初值播种，之后由页面
 * 自身状态接管，不做双向同步。
 */
const abilitiesRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/abilities",
	component: AbilitiesPage,
	validateSearch: (search: Record<string, unknown>) => ({
		...(typeof search.detail === "string" ? { detail: search.detail } : {}),
		...(typeof search.q === "string" && search.q ? { q: search.q } : {}),
		...(search.scope === "mine" || search.scope === "discover" ? { scope: search.scope } : {}),
	}),
});

/** 旧深链：智能体中心与团队页已删除（ADR-0186），自建智能体迁移成了技能，落到能力页。 */
const agentsRedirectRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/agents",
	beforeLoad: () => {
		throw redirect({ to: "/abilities", replace: true });
	},
});

const agentTeamsRedirectRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/agent-teams",
	beforeLoad: () => {
		throw redirect({ to: "/abilities", replace: true });
	},
});

/** 旧深链：曾经的独立详情页改为能力页抽屉。 */
const abilityDetailRedirectRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/abilities/$type/$slug",
	beforeLoad: ({ params }) => {
		throw redirect({
			to: "/abilities",
			search: { detail: `${params.type}:${params.slug}` },
			replace: true,
		});
	},
});

/** 旧深链：/skills 一律并入能力页（ADR-0049）。 */
const skillsRedirectRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/skills",
	beforeLoad: () => {
		throw redirect({ to: "/abilities", replace: true });
	},
});

const pluginsRedirectRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/plugins",
	beforeLoad: () => {
		throw redirect({ to: "/abilities", replace: true });
	},
});

const knowledgeRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/knowledge",
	component: KnowledgeBasePage,
});

const knowledgeListRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/knowledge/all",
	component: KnowledgeBaseListPage,
});

const settingsTabRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/settings/$tab",
	component: SettingsPage,
	pendingComponent: NoPendingComponent,
	validateSearch: (search: Record<string, unknown>) => {
		const section = typeof search.section === "string" ? search.section : undefined;
		const h2 = typeof search.h2 === "string" ? search.h2 : undefined;
		const nav = typeof search.nav === "string" ? search.nav : undefined;
		// `<pluginId>/<viewId>`：设置壳内嵌打开某个插件工作区视图（ADR-0105）。
		const view = typeof search.view === "string" ? search.view : undefined;
		const params = view && isWorkspaceViewParams(search.params) ? search.params : undefined;
		return {
			...(section ? { section } : {}),
			...(h2 ? { h2 } : {}),
			...(nav ? { nav } : {}),
			...(view ? { view } : {}),
			...(params ? { params } : {}),
		};
	},
});

const projectDetailRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/project/$cwd",
	component: ProjectDetailPage,
});

const newSessionRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/new-session",
	validateSearch: (search: Record<string, unknown>) => ({
		...(typeof search.cwd === "string" ? { cwd: search.cwd } : {}),
	}),
	component: NewSessionPage,
});

const legacyNewSessionRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/new-session/$cwd",
	beforeLoad: ({ params }) => {
		throw redirect({ to: "/new-session", search: { cwd: params.cwd } });
	},
});

const sessionViewerRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/viewer/$path",
	component: SessionViewerPage,
	validateSearch: (search: Record<string, unknown>) => ({
		...(search.origin === "subagent" ? { origin: "subagent" as const } : {}),
		// Heads a child session, whose file name says nothing to people.
		...(typeof search.title === "string" && search.title ? { title: search.title } : {}),
	}),
});

const themePageRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: THEME_HOSTED_ROUTE_PATH,
	component: ThemePageRoute,
});

/** 插件工作区视图整页路由（`/workspace/$pluginId/$viewId`）。 */
const pluginWorkspaceViewRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: PLUGIN_HOSTED_ROUTE_PATH,
	validateSearch: (search: Record<string, unknown>) =>
		isWorkspaceViewParams(search.params) ? { params: search.params } : {},
	component: PluginWorkspaceViewRoute,
	pendingComponent: NoPendingComponent,
});

const routeTree = rootRoute.addChildren([
	indexRoute,
	automationRoute,
	batchTasksRoute,
	agentsRedirectRoute,
	agentTeamsRedirectRoute,
	knowledgeRoute,
	knowledgeListRoute,
	abilitiesRoute,
	abilityDetailRedirectRoute,
	skillsRedirectRoute,
	pluginsRedirectRoute,
	settingsTabRoute,
	projectDetailRoute,
	newSessionRoute,
	legacyNewSessionRoute,
	sessionViewerRoute,
	pluginWorkspaceViewRoute,
	themePageRoute,
]);

export const router = createRouter({
	routeTree,
	history: createHashHistory(),
	defaultNotFoundComponent: ChatPage,
	defaultErrorComponent: RouteErrorWithPaint,
	defaultPendingComponent: RouteContentLoadingView,
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
