import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { DOMAIN_SKILL_CAPABILITIES } from "@vetta-org/capability-sdk";
import { ipcMain } from "electron";
import { getBuiltinSkillPaths } from "../builtin-skills.js";
import { mainT } from "../i18n/index.js";
import { pluginAgentContributionService } from "../plugins/plugin-catalog.js";
import { importSkillArchive } from "../skills/skill-import.js";
import { getDesktopSkillService, getSkillBaseDir } from "../skills/skill-service.js";
import {
	convertRegularSkillToSwarm,
	convertSwarmSkillToRegular,
	createSwarmSkill,
	previewSwarmSkillWrite,
	readSwarmSkill,
	updateSwarmSkill,
} from "../skills/swarm-skill-service.js";
import { allowProjectRoot } from "./fs.js";

function assertNonEmptyString(value: unknown, fieldName: string): asserts value is string {
	if (typeof value !== "string" || value.trim().length === 0) {
		throw new Error(`Invalid ${fieldName}`);
	}
}

export function registerSkillsIpc(): () => void {
	const skills = getDesktopSkillService();
	// 允许通用 fs IPC 读取技能目录下的文件（用于 SKILL.md 预览等）
	allowProjectRoot(getSkillBaseDir());
	// 通用 Agent Skill（只读）预览：放行全局 ~/.agents/skills。
	allowProjectRoot(join(homedir(), ".agents", "skills"));
	for (const root of getBuiltinSkillPaths()) {
		allowProjectRoot(root);
	}

	ipcMain.handle("vetta:skills:list", async (_event, cwd: unknown) => {
		const resolvedCwd = typeof cwd === "string" && cwd.trim().length > 0 ? cwd : undefined;
		// Plugin skill packages live under system-plugins / ~/.vetta/plugins; allow
		// roots so slash/detail previews can read SKILL.md via fs IPC if needed.
		const pluginSkillPaths =
			pluginAgentContributionService.buildRuntimeConfig()?.skillPathContributions?.flatMap((c) => c.paths) ?? [];
		for (const root of pluginSkillPaths) {
			try {
				allowProjectRoot(root);
			} catch {
				// ignore invalid roots
			}
		}
		return skills.list(resolvedCwd);
	});

	/**
	 * 官方能力市场已随 vetta 服务端下线（ADR-0156）。插件 SDK 的
	 * `skills.installFromMarket` 仍保留在合同里，这里显式报错而不是静默失败，
	 * 让调用方知道该改用 GitHub 开放市场。
	 */
	ipcMain.handle("vetta:skills:install-from-market-slug", async (_event, _type: unknown, slug: unknown) => {
		assertNonEmptyString(slug, "slug");
		throw new Error("Vetta 官方能力市场已下线，请使用 GitHub 开放市场");
	});

	ipcMain.handle("vetta:skills:uninstall", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		await skills.uninstall(name);
	});

	ipcMain.handle("vetta:skills:toggle", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		return skills.toggle(name);
	});

	ipcMain.handle("vetta:skills:get-market-manifest", async () => {
		return skills.getManifest();
	});

	ipcMain.handle("vetta:skills:get-skill-md-path", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		const skillMd = join(getSkillBaseDir(), name, "SKILL.md");
		if (existsSync(skillMd)) {
			return skillMd;
		}
		// 通用 Agent Skill（只读）预览：回退到全局 ~/.agents/skills/<name>/SKILL.md。
		const agentSkillMd = join(homedir(), ".agents", "skills", name, "SKILL.md");
		if (existsSync(agentSkillMd)) {
			return agentSkillMd;
		}
		for (const builtinSkillDir of getBuiltinSkillPaths()) {
			const builtinSkillMd = join(builtinSkillDir, "SKILL.md");
			if (builtinSkillDir.endsWith(`${sep}${name}`) && existsSync(builtinSkillMd)) {
				return builtinSkillMd;
			}
		}
		throw new Error(`SKILL.md 不存在：${skillMd}`);
	});

	ipcMain.handle("vetta:skills:swarm:read", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		return readSwarmSkill(name);
	});

	ipcMain.handle("vetta:skills:swarm:preview", async (_event, request: unknown) => {
		const operation =
			typeof request === "object" && request !== null ? (request as { operation?: unknown }).operation : undefined;
		if (operation === "create") {
			return previewSwarmSkillWrite({
				operation,
				...DOMAIN_SKILL_CAPABILITIES.SWARM_CREATE.parseInput(request),
			});
		}
		if (operation === "update") {
			return previewSwarmSkillWrite({
				operation,
				...DOMAIN_SKILL_CAPABILITIES.SWARM_UPDATE.parseInput(request),
			});
		}
		throw new Error("Invalid operation");
	});

	ipcMain.handle("vetta:skills:swarm:create", async (_event, input: unknown) =>
		createSwarmSkill(DOMAIN_SKILL_CAPABILITIES.SWARM_CREATE.parseInput(input)),
	);

	ipcMain.handle("vetta:skills:swarm:update", async (_event, input: unknown) => {
		const { name, ...patch } = DOMAIN_SKILL_CAPABILITIES.SWARM_UPDATE.parseInput(input);
		return updateSwarmSkill(name, patch);
	});

	ipcMain.handle("vetta:skills:swarm:convert-to-regular", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		await convertSwarmSkillToRegular(name);
	});

	ipcMain.handle("vetta:skills:swarm:convert-from-regular", async (_event, name: unknown) => {
		assertNonEmptyString(name, "name");
		await convertRegularSkillToSwarm(name);
	});

	ipcMain.handle("vetta:skills:import-custom", async (_event, archiveBuffer: unknown) => {
		if (!(archiveBuffer instanceof ArrayBuffer) && !Buffer.isBuffer(archiveBuffer)) {
			throw new Error("Invalid archive buffer");
		}
		const buffer = Buffer.isBuffer(archiveBuffer) ? archiveBuffer : Buffer.from(archiveBuffer as ArrayBuffer);
		if (buffer.length < 2) throw new Error(mainT("skillImport.emptyArchive"));

		const { name } = await importSkillArchive(buffer);
		return { name, type: "skill" as const };
	});

	return () => {
		ipcMain.removeHandler("vetta:skills:list");
		ipcMain.removeHandler("vetta:skills:install-from-market");
		ipcMain.removeHandler("vetta:skills:install-from-market-slug");
		ipcMain.removeHandler("vetta:skills:uninstall");
		ipcMain.removeHandler("vetta:skills:toggle");
		ipcMain.removeHandler("vetta:skills:get-market-manifest");
		ipcMain.removeHandler("vetta:skills:get-skill-md-path");
		ipcMain.removeHandler("vetta:skills:import-custom");
		ipcMain.removeHandler("vetta:skills:swarm:read");
		ipcMain.removeHandler("vetta:skills:swarm:preview");
		ipcMain.removeHandler("vetta:skills:swarm:create");
		ipcMain.removeHandler("vetta:skills:swarm:update");
		ipcMain.removeHandler("vetta:skills:swarm:convert-to-regular");
		ipcMain.removeHandler("vetta:skills:swarm:convert-from-regular");
	};
}
