import { execSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, sep } from "node:path";
import { getVettaHomePath } from "@vetta/action-rpc";
import { DOMAIN_SKILL_CAPABILITIES } from "@vetta-org/capability-sdk";
import AdmZip from "adm-zip";
import { ipcMain } from "electron";
import { recordAbilityInstall } from "../abilities/ability-ledger.js";
import { getBuiltinSkillPaths } from "../builtin-skills.js";
import { mainT } from "../i18n/index.js";
import { pluginAgentContributionService } from "../plugins/plugin-catalog.js";
import { parseFrontmatter, rewriteFrontmatterDescription } from "../skills/skill-frontmatter.js";
import {
	getDesktopSkillService,
	getSkillBaseDir,
	readSkillsManifest,
	recordSkillResourceEvent,
	writeSkillsManifest,
} from "../skills/skill-service.js";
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

const tmpBaseDir = join(getVettaHomePath(), "tmp");

function findShallowestSkillMd(rootDir: string): string | null {
	const holder: { best: { path: string; depth: number } | null } = { best: null };
	const walk = (dir: string, depth: number): void => {
		let entries: string[];
		try {
			entries = readdirSync(dir);
		} catch {
			return;
		}
		for (const entry of entries) {
			const full = join(dir, entry);
			let st: ReturnType<typeof statSync>;
			try {
				st = statSync(full);
			} catch {
				continue;
			}
			if (st.isFile() && entry === "SKILL.md") {
				if (!holder.best || depth < holder.best.depth) holder.best = { path: full, depth };
			} else if (st.isDirectory()) {
				walk(full, depth + 1);
			}
		}
	};
	walk(rootDir, 0);
	return holder.best?.path ?? null;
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

		await mkdir(tmpBaseDir, { recursive: true });
		const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
		const extractDir = join(tmpBaseDir, `_import_${stamp}`);
		await mkdir(extractDir, { recursive: true });

		try {
			const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b;
			const isGzip = buffer[0] === 0x1f && buffer[1] === 0x8b;

			if (isZip) {
				const zip = new AdmZip(buffer);
				zip.extractAllTo(extractDir, true);
			} else if (isGzip) {
				const tmpFile = join(tmpBaseDir, `_import_${stamp}.tar.gz`);
				try {
					await writeFile(tmpFile, buffer);
					execSync(`tar -xzf "${tmpFile}" -C "${extractDir}"`, { timeout: 30000 });
				} finally {
					await rm(tmpFile, { force: true }).catch(() => {});
				}
			} else {
				throw new Error(mainT("skillImport.unsupportedFormat"));
			}

			const skillMdPath = findShallowestSkillMd(extractDir);
			if (!skillMdPath) throw new Error(mainT("skillImport.skillMdNotFound"));

			const fm = parseFrontmatter(readFileSync(skillMdPath, "utf-8"));
			if (!fm.name) throw new Error(mainT("skillImport.missingName"));
			if (!fm.description) throw new Error(mainT("skillImport.missingDescription"));
			if (!/^[a-z0-9-]{1,64}$/.test(fm.name)) {
				throw new Error(mainT("skillImport.invalidName"));
			}

			const skillsBaseDir = getSkillBaseDir();
			const targetDir = join(skillsBaseDir, fm.name);
			const manifest = readSkillsManifest();
			if (manifest[fm.name] || existsSync(targetDir)) {
				throw new Error(mainT("skillImport.alreadyExists", { name: fm.name }));
			}

			await mkdir(skillsBaseDir, { recursive: true });
			cpSync(dirname(skillMdPath), targetDir, { recursive: true });

			// 规范化落盘后的 SKILL.md：将 description 重写为 double-quoted，避免内含 `:` 等字符
			// 触发 agent 端 YAML 解析失败导致技能加载不出来。
			try {
				const targetSkillMd = join(targetDir, "SKILL.md");
				const original = readFileSync(targetSkillMd, "utf-8");
				const normalized = rewriteFrontmatterDescription(original, fm.description);
				if (normalized !== original) {
					writeFileSync(targetSkillMd, normalized, "utf-8");
				}
			} catch {
				// 规范化失败不阻塞导入，保留原始文件
			}

			manifest[fm.name] = {
				name: fm.name,
				version: fm.version || "0.0.0",
				installedAt: new Date().toISOString(),
				source: "custom",
				enabled: true,
				type: "skill",
				alias: fm.alias,
				description: fm.description,
			};
			writeSkillsManifest(manifest);
			recordAbilityInstall("skill", fm.name, fm.version || "0.0.0");
			recordSkillResourceEvent({
				name: fm.name,
				type: "skill",
				source: "custom",
				operation: "imported",
			});

			return { name: fm.name, type: "skill" as const };
		} finally {
			await rm(extractDir, { recursive: true, force: true }).catch(() => {});
		}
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
