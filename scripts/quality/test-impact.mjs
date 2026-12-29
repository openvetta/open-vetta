/**
 * Fast, task-scoped test selection for local development and coding agents.
 * CI uses the same file-level selection through test:changed on each supported platform.
 *
 * Usage:
 *   bun run test:impact
 *   bun run test:impact -- packages/ai/src/provider.ts packages/ai/test/provider.test.ts
 *   bun run test:impact --dry-run -- packages/ai/src/provider.ts
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import {
	buildableTestDependencies,
	changedFiles,
	isDirectRun,
	ok,
	parseFileSelectionArgs,
	repoRoot,
	runBun,
	WORKSPACE_PACKAGES,
	walkFiles,
} from "./lib.mjs";

const ROOT_GLOBAL_TEST_FILES = new Set([
	"biome.json",
	"biome.jsonc",
	"bun.lock",
	"package.json",
	"turbo.json",
	"tsconfig.base.json",
	"tsconfig.json",
]);
const CODE_FILE_PATTERN = /\.(?:[cm]?[jt]sx?)$/i;
const TEST_FILE_PATTERN = /(?:^|\/)(?:test|tests|__tests__)(?:\/|$)|\.(?:test|spec)\.[cm]?[jt]sx?$/i;
const PACKAGE_CONFIG_PATTERN =
	/(?:^|\/)(?:package\.json|vitest\.config\.[cm]?[jt]s|vite\.config\.[cm]?[jt]s|tsconfig(?:\.[^.]+)?\.json)$/i;
const RUNTIME_CONTRACT_PATTERN = /(?:^|\/)plugin\.json$/i;
const QUALITY_GATES_TEST = "scripts/quality/quality-gates.test.mjs";
const PLUGIN_MANIFESTS_TEST = "scripts/quality/plugin-manifests.test.mjs";
/**
 * 会在构建产物就绪前加载工作区源码的质量测试，需要先构建它们按包导出解析到的依赖包。
 * `plugin-manifests.test.mjs` 导入 plugin-sdk 源码，再解析 `@vetta-org/capability-sdk` 的 dist 入口，
 * 与 `test:quality` 开头构建 capability-sdk 是同一个原因。
 */
const QUALITY_TEST_BUILD_DEPENDENCIES = new Map([[PLUGIN_MANIFESTS_TEST, ["@vetta-org/capability-sdk"]]]);
const WORKFLOW_CONTRACT_TESTS = new Map([
	[".github/workflows/desktop-packaged.yml", "scripts/quality/desktop-packaging-scope.test.mjs"],
	[".github/workflows/desktop-release.yml", "scripts/quality/desktop-release-workflow.test.mjs"],
]);

/**
 * Keep narrowly reviewed source-to-test mappings here when Vitest's dependency
 * graph is unavailable or substantially broader than the component contract.
 * Mapped tests must exercise the source through its production contract or public
 * host path. Unmapped sources and public exports retain dependency-based selection.
 */
const MODEL_SELECTOR_VIEW_TEST = "src/renderer/domains/conversation/components/ModelSelectorView.test.tsx";
const desktopTests = (...tests) => ({ workspaceKey: "desktop", tests });
const goalTests = {
	workspaceKey: "coding-agent",
	tests: [
		"test/composition/continuation-orchestration.test.ts",
		"test/composition/goal-execution.test.ts",
		"test/features/goal/goal-session-extension.test.ts",
	],
};
const PROJECTS_PANEL_TEST = "src/renderer/domains/project/components/sidebar/projects/panel/ProjectsPanel.test.tsx";
const EXPLICIT_SOURCE_TESTS = new Map([
	// 侧栏项目区与对话区的视图由桌面侧栏面板测试以真实组件渲染并交互。
	...[
		"packages/theme-ui/src/project/SidebarProjectDisclosure.tsx",
		"packages/theme-ui/src/project/DefaultConversationSectionView.tsx",
		"packages/theme-ui/src/sidebar/AddProjectMenuTriggerView.tsx",
		"packages/theme-ui/src/sidebar/SidebarSectionActionButton.tsx",
	].map((source) => [source, desktopTests(PROJECTS_PANEL_TEST)]),
	[
		"packages/theme-ui/src/project/DefaultSessionRowView.tsx",
		desktopTests(
			PROJECTS_PANEL_TEST,
			"src/renderer/domains/project/components/sidebar/projects/panel/DefaultSessionRowView.test.tsx",
		),
	],
	// Real Electron geometry covers the shared shell together with desktop's macOS background rules.
	...[
		"packages/theme-ui/src/layout/AppFrame.tsx",
		"apps/desktop/src/renderer/styles.css",
		"apps/desktop/e2e/fixtures/app-frame-layout.tsx",
		"apps/desktop/scripts/app-frame-layout.node-test.mjs",
	].map((source) => [source, desktopTests("src/renderer/root-layout/AppFrame.layout.test.ts")]),
	["apps/desktop/src/renderer/remote-desktop-host.ts", desktopTests("src/renderer/remote-desktop-host.test.ts")],
	// contracts.ts 只导出类型，Vitest 依赖图选不出关联测试；会话历史摘要由 Node 会话目录生产，
	// 用其合同测试兜底，避免这类纯类型合同变更没有任何测试可跑。
	[
		"packages/runtime-core/src/contracts.ts",
		{ workspaceKey: "runtime-node", tests: ["test/conversation/file-conversation-session-services.test.ts"] },
	],
	// 宿主向插件转发的导出清单是手写字符串：漏列会让插件在 load-definition 阶段整份失败
	// （0.6.9 的 Git 面板即如此），由契约测试比对清单与真实导出的全集。
	[
		"apps/desktop/src/main/plugins/plugin-protocol.ts",
		desktopTests("src/main/plugins/plugin-protocol-contract.test.ts"),
	],
	// official.ts 只导出官方插件 API 的类型，Vitest 依赖图看不到类型断言；由公共 API 测试覆盖。
	["packages/plugins/plugin-sdk/src/official.ts", { workspaceKey: "plugin-sdk", tests: ["test/public-api.test.ts"] }],
	// `edit` 的锚点模式由内容定位取代（ADR-0157）：这两个源文件与其测试已删除，行为由新测试覆盖。
	...[
		"packages/runtime-node/src/coding/shared/anchors.ts",
		"packages/runtime-node/test/coding-suite/shared/anchors.test.ts",
	].map((source) => [
		source,
		{ workspaceKey: "runtime-node", tests: ["test/coding-suite/shared/numbered-lines.test.ts"] },
	]),
	...[
		"packages/runtime-node/src/coding/tools/edit/anchor-edit.ts",
		"packages/runtime-node/test/coding-suite/edit/edit-anchors.test.ts",
	].map((source) => [
		source,
		{
			workspaceKey: "runtime-node",
			tests: ["test/coding-suite/edit/edit-block.test.ts", "test/coding-suite/edit/edit-runtime-contract.test.ts"],
		},
	]),
	[
		"packages/ai/src/providers/google-stream/request.ts",
		{ workspaceKey: "ai", tests: ["test/google-native-adapters.test.ts"] },
	],
	["packages/coding-agent/src/features/goal/goal-feature.ts", goalTests],
	["packages/coding-agent/src/features/goal/goal-runtime.ts", goalTests],
	["packages/coding-agent/src/features/goal/goal-session-extension.ts", goalTests],
	["packages/theme-ui/src/chat/ModelSelectorTrigger.tsx", desktopTests(MODEL_SELECTOR_VIEW_TEST)],
	["packages/ui/src/dropdown-menu.tsx", desktopTests(MODEL_SELECTOR_VIEW_TEST)],
	["packages/theme-ui/src/chat/ModelSelectorView.tsx", desktopTests(MODEL_SELECTOR_VIEW_TEST)],
	["packages/theme-ui/src/chat/index.ts", desktopTests(MODEL_SELECTOR_VIEW_TEST)],
	// 相对时间标签由桌面包装层传入界面语言；测试既断言 theme-ui 的公共函数，也渲染包装组件。
	[
		"packages/theme-ui/src/chat/MessageActions.tsx",
		desktopTests("src/renderer/domains/conversation/components/message-list/RelativeTimeLabel.i18n.test.tsx"),
	],
	[
		"packages/theme-ui/src/overlays/UpdateCheckerView.tsx",
		desktopTests("src/renderer/shared/components/UpdateChecker.test.tsx"),
	],
	[
		"packages/theme-ui/src/settings/ModelsFetchedModelsDrawerView.tsx",
		desktopTests("src/renderer/domains/settings/components/ModelsFetchedModelsDrawer.test.tsx"),
	],
	// 设置侧栏分组/图标由桌面测试以真实组件渲染与交互。
	[
		"packages/theme-ui/src/settings/SettingsSidebarView.tsx",
		desktopTests("src/renderer/domains/settings/components/SettingsSidebar.test.tsx"),
	],
	// 页头模型字段是类型合同，行为落在设置子页写页头的测试里。
	[
		"packages/theme-sdk/src/app-shell/types.ts",
		desktopTests("src/renderer/domains/settings/components/useSettingsPageHeader.test.tsx"),
	],
	// 设置包 barrel 新增的导出由这个桌面测试从 `@vetta-org/theme-ui/settings` 消费。
	[
		"packages/theme-ui/src/settings/index.ts",
		desktopTests("src/renderer/domains/settings/components/ModelsFetchedModelsDrawer.test.tsx"),
	],
	// 技能导入处理器此前没有任何测试；该测试用真实压缩包走完整的导入处理器，由它兜底。
	["apps/desktop/src/main/ipc/skills.ts", desktopTests("src/main/ipc/skills-import-i18n.test.ts")],
]);

function workspaceForFile(file) {
	return [...WORKSPACE_PACKAGES]
		.sort((left, right) => right.dir.length - left.dir.length)
		.find((pkg) => file === pkg.dir || file.startsWith(`${pkg.dir}/`));
}

function parseBunCommand(command) {
	const match = command.trim().match(/^bun\s+(.+)$/u);
	return match ? match[1].trim().split(/\s+/u).filter(Boolean) : null;
}

function staticVitestArgs(command) {
	const normalized = command.replaceAll("\\", "/");
	const match = normalized.match(/^bun\s+\S*scripts\/quality\/run-vitest\.mjs(?:\s+(.*))?$/);
	if (!match) return null;
	return (match[1] ?? "")
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.filter((arg) => arg !== "--run");
}

function targetedTestConfiguration(testScript) {
	if (typeof testScript !== "string") return null;
	const commands = testScript.split(/\s*&&\s*/u);
	const vitestArgs = staticVitestArgs(commands.at(-1) ?? "");
	if (!vitestArgs) return null;
	const prerequisites = commands.slice(0, -1).map(parseBunCommand);
	if (prerequisites.some((command) => !command)) return null;
	return { prerequisites, vitestArgs };
}

function targetForWorkspace(grouped, workspace, selectionErrors) {
	let target = grouped.get(workspace.key);
	if (target) return target;
	const configuration = targetedTestConfiguration(workspace.scripts.test);
	if (!configuration) {
		selectionErrors.push(`${workspace.key} has no targeted Vitest entry point`);
		return null;
	}
	target = {
		key: workspace.key,
		dir: workspace.dir,
		packageName: workspace.name,
		prerequisites: configuration.prerequisites,
		vitestArgs: configuration.vitestArgs,
		directTests: [],
		relatedSources: [],
	};
	grouped.set(workspace.key, target);
	return target;
}

export function parseImpactArgs(args, root = repoRoot) {
	const dryRun = args.includes("--dry-run");
	const selection = parseFileSelectionArgs(
		args.filter((arg) => arg !== "--dry-run"),
		"origin/dev",
		root,
	);
	return { ...selection, dryRun };
}

function addTargetFile(grouped, workspace, relativeFile, selectionErrors) {
	if (!workspace.scripts.test) {
		selectionErrors.push(`${workspace.key} has no targeted test entry point for ${workspace.dir}/${relativeFile}`);
		return;
	}
	const target = targetForWorkspace(grouped, workspace, selectionErrors);
	if (!target) return;
	if (TEST_FILE_PATTERN.test(relativeFile)) target.directTests.push(relativeFile);
	else target.relatedSources.push(relativeFile);
}

function importedSpecifiers(file) {
	try {
		return ts.preProcessFile(readFileSync(file, "utf8"), true, true).importedFiles.map(({ fileName }) => fileName);
	} catch {
		return [];
	}
}

function dependencyImporterFiles(workspace, dependencies) {
	const packageRoot = join(repoRoot, workspace.dir);
	return walkFiles(packageRoot)
		.map((absolute) => ({
			absolute,
			relative: relative(packageRoot, absolute).replaceAll("\\", "/"),
		}))
		.filter(({ relative: relativeFile }) => /^(?:src|test|tests|scripts)\//u.test(relativeFile))
		.filter(({ absolute }) =>
			importedSpecifiers(absolute).some((specifier) =>
				dependencies.some((dependency) => specifier === dependency || specifier.startsWith(`${dependency}/`)),
			),
		)
		.map(({ relative: relativeFile }) => relativeFile)
		.sort();
}

function companionTest(file, pathExists) {
	if (TEST_FILE_PATTERN.test(file)) return file;
	const extension = file.match(/\.[^./]+$/u)?.[0];
	if (!extension) return null;
	const candidate = `${file.slice(0, -extension.length)}.test${extension}`;
	return pathExists(candidate) ? candidate : null;
}

function qualityTestsForFiles(files, pathExists) {
	const tests = [];
	for (const file of files) {
		if (RUNTIME_CONTRACT_PATTERN.test(file)) {
			tests.push(PLUGIN_MANIFESTS_TEST);
			continue;
		}
		if (file.startsWith(".github/workflows/")) {
			tests.push(WORKFLOW_CONTRACT_TESTS.get(file) ?? QUALITY_GATES_TEST);
			continue;
		}
		if (file.startsWith("scripts/")) {
			tests.push(companionTest(file, pathExists) ?? QUALITY_GATES_TEST);
			continue;
		}
		if (file === "package.json" || file === "turbo.json") tests.push(QUALITY_GATES_TEST);
	}
	return [...new Set(tests)].sort();
}

export function createImpactTestPlan(
	files,
	pathExists = (file) => existsSync(join(repoRoot, file)),
	{ lockfileImpacts = [] } = {},
) {
	const normalizedFiles = [...new Set(files.map((file) => file.replaceAll("\\", "/")))].sort();
	const qualityTests = qualityTestsForFiles(normalizedFiles, pathExists);
	const runQuality = qualityTests.length > 0;
	const selectionErrors = [];

	const grouped = new Map();
	for (const impact of lockfileImpacts) {
		const workspace = WORKSPACE_PACKAGES.find((candidate) => candidate.key === impact.key);
		if (!workspace) {
			selectionErrors.push(`bun.lock changed unknown workspace ${impact.key}`);
			continue;
		}
		if (impact.dependencies.length === 0) {
			selectionErrors.push(`bun.lock changed ${impact.key} without an identifiable direct dependency`);
			continue;
		}
		const importers = dependencyImporterFiles(workspace, impact.dependencies);
		if (importers.length === 0) {
			selectionErrors.push(
				`bun.lock changed ${impact.key} dependencies ${impact.dependencies.join(", ")} without importing source files`,
			);
			continue;
		}
		for (const relativeFile of importers) addTargetFile(grouped, workspace, relativeFile, selectionErrors);
	}
	for (const file of normalizedFiles) {
		if (file.startsWith("scripts/") || ROOT_GLOBAL_TEST_FILES.has(file)) continue;
		const workspace = workspaceForFile(file);
		if (!workspace) continue;
		const relativeFile = file.slice(workspace.dir.length + 1);
		if (!pathExists(file)) {
			selectionErrors.push(`${file} was deleted; add an explicit regression test or mapping`);
			continue;
		}
		if (RUNTIME_CONTRACT_PATTERN.test(relativeFile)) {
			continue;
		}
		if (PACKAGE_CONFIG_PATTERN.test(relativeFile)) {
			continue;
		}
		const mapped = EXPLICIT_SOURCE_TESTS.get(file);
		if (mapped) {
			const testWorkspace = WORKSPACE_PACKAGES.find((candidate) => candidate.key === mapped.workspaceKey);
			const missingTests = mapped.tests.filter((test) => !pathExists(`${testWorkspace?.dir ?? ""}/${test}`));
			if (!testWorkspace?.scripts.test || missingTests.length > 0) {
				selectionErrors.push(`${file} has an invalid explicit test mapping`);
				continue;
			}
			const target = targetForWorkspace(grouped, testWorkspace, selectionErrors);
			target?.directTests.push(...mapped.tests);
			continue;
		}
		if (!CODE_FILE_PATTERN.test(relativeFile)) continue;
		addTargetFile(grouped, workspace, relativeFile, selectionErrors);
	}

	return {
		files: normalizedFiles,
		lockfileImpacts,
		qualityTests,
		runQuality,
		selectionErrors: [...new Set(selectionErrors)].sort(),
		targets: [...grouped.values()]
			.map((target) => ({
				...target,
				directTests: [...new Set(target.directTests)].sort(),
				relatedSources: [...new Set(target.relatedSources)].sort(),
			}))
			.sort((left, right) => left.key.localeCompare(right.key)),
	};
}

function runCapturedBun(args, cwd) {
	const result = spawnSync("bun", args, {
		cwd,
		encoding: "utf8",
		env: process.env,
		maxBuffer: 64 * 1024 * 1024,
		shell: false,
	});
	if (result.stdout) process.stdout.write(result.stdout);
	if (result.stderr) process.stderr.write(result.stderr);
	if (result.error) console.error(result.error.message);
	return {
		code: result.status ?? 1,
		output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
	};
}

const NO_TESTS_PATTERN = /No test files found|No test suite found/i;

/**
 * Direct tests already ran, so the first pass leaves them out. If nothing else is
 * related, the sources still count as covered when those direct tests import them.
 */
export function relatedTestsExitCode(directTests, runRelated) {
	const remaining = runRelated(directTests);
	if (remaining.code === 0) return 0;
	if (!NO_TESTS_PATTERN.test(remaining.output)) return remaining.code;
	if (directTests.length === 0) return null;

	const all = runRelated([]);
	if (all.code === 0) return 0;
	return NO_TESTS_PATTERN.test(all.output) ? null : all.code;
}

function runTargetedTests(target) {
	const cwd = join(repoRoot, target.dir);
	const runner = join(repoRoot, "scripts/quality/run-vitest.mjs");
	for (const prerequisite of target.prerequisites) {
		ok(`[test:impact] ${target.key}: prerequisite bun ${prerequisite.join(" ")}`);
		const prerequisiteCode = runBun(prerequisite, { cwd });
		if (prerequisiteCode !== 0) return prerequisiteCode;
	}
	if (target.directTests.length > 0) {
		ok(`[test:impact] ${target.key}: direct tests ${target.directTests.join(", ")}`);
		const directCode = runBun([runner, "--run", ...target.vitestArgs, ...target.directTests], { cwd });
		if (directCode !== 0) return directCode;
	}
	if (target.relatedSources.length === 0) return 0;

	ok(`[test:impact] ${target.key}: tests related to ${target.relatedSources.join(", ")}`);
	const code = relatedTestsExitCode(target.directTests, (excludedTests) =>
		runCapturedBun(
			[
				runner,
				"related",
				...target.relatedSources,
				"--run",
				"--passWithNoTests=false",
				...target.vitestArgs,
				...excludedTests.map((test) => `--exclude=${test}`),
			],
			cwd,
		),
	);
	if (code !== null) return code;

	console.error(`[test:impact] ${target.key}: no related tests found; add a regression test or explicit test mapping`);
	return 1;
}

function printPlan(plan, selection) {
	console.log(
		selection.files.length > 0
			? `[test:impact] scope=explicit files=${selection.files.length}`
			: `[test:impact] scope=git base=${selection.base}`,
	);
	console.log(`[test:impact] changed files: ${plan.files.length}`);
	if (plan.runQuality) console.log(`[test:impact] quality tests: ${plan.qualityTests.join(", ")}`);
	for (const target of plan.targets) {
		const mode = `direct=${target.directTests.length}, related=${target.relatedSources.length}`;
		console.log(`[test:impact] ${target.key}: ${mode}`);
	}
	if (plan.selectionErrors.length > 0) {
		console.log(`[test:impact] selection errors: ${plan.selectionErrors.join("; ")}`);
	}
}

/** 计划中需要先构建的工作区依赖：包测试依赖 + 质量测试显式要求的包。 */
export function impactBuildDependencies(plan) {
	const dependencies = new Set(buildableTestDependencies(plan.targets.map((target) => target.key)));
	for (const test of plan.qualityTests) {
		for (const packageName of QUALITY_TEST_BUILD_DEPENDENCIES.get(test) ?? []) dependencies.add(packageName);
	}
	return [...dependencies];
}

export function runImpactTestPlan(plan) {
	if (plan.selectionErrors.length > 0) return 1;
	const buildDependencies = impactBuildDependencies(plan);
	if (buildDependencies.length > 0) {
		ok(`[test:impact] building workspace dependencies: ${buildDependencies.join(", ")}`);
		const buildCode = runBun([
			"x",
			"turbo",
			"run",
			"build",
			"--summarize",
			...buildDependencies.map((packageName) => `--filter=${packageName}`),
		]);
		if (buildCode !== 0) return buildCode;
	}
	if (plan.runQuality) {
		const qualityCode = runBun([join(repoRoot, "scripts/quality/run-vitest.mjs"), "--run", ...plan.qualityTests]);
		if (qualityCode !== 0) return qualityCode;
	}
	if (plan.targets.length === 0) {
		ok("[test:impact] no affected testable code; skip");
		return 0;
	}

	for (const target of plan.targets) {
		const code = runTargetedTests(target);
		if (code !== 0) return code;
	}
	return 0;
}

export function main(args = process.argv.slice(2)) {
	try {
		const selection = parseImpactArgs(args);
		const files = selection.files.length > 0 ? selection.files : changedFiles(selection.base);
		if (files.some((file) => file.replaceAll("\\", "/") === "bun.lock")) {
			return runBun(["run", "test:changed", "--base", selection.base, "--", ...files]);
		}
		const plan = createImpactTestPlan(files);
		printPlan(plan, selection);
		if (files.length === 0 || selection.dryRun) return 0;
		return runImpactTestPlan(plan);
	} catch (error) {
		console.error(`[test:impact] ${error instanceof Error ? error.message : String(error)}`);
		return 1;
	}
}

if (isDirectRun(import.meta.url)) process.exit(main());
