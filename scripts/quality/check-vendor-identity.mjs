/**
 * Fail if committed/staged sources impersonate third-party AI vendor clients
 * (Claude Code, VS Code Copilot, Codex CLI, Gemini CLI / Antigravity).
 *
 * Usage:
 *   bun run scripts/quality/check-vendor-identity.mjs
 *   bun run scripts/quality/check-vendor-identity.mjs --staged
 *   bun run scripts/quality/check-vendor-identity.mjs <file...>
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { fail, isBinaryLike, isDirectRun, ok, readText, rel, repoRoot, stagedFiles, walkFiles } from "./lib.mjs";

// Build markers at runtime so this guard file is never flagged by its own rules.
const RULES = [
	{ rule: "claude-code-ua", re: new RegExp(["claude", "-cli/"].join("")) },
	{ rule: "claude-code-prompt", re: new RegExp(["You are ", "Claude Code"].join("")) },
	{
		rule: "claude-code-beta",
		re: new RegExp([["claude", "-code-20250219"].join(""), ["oauth", "-2025-04-20"].join("")].join("|")),
	},
	{ rule: "claude-code-app-header", re: new RegExp(['"x', '-app"'].join("")) },
	{
		rule: "claude-code-tool-names",
		re: new RegExp([["Claude", "CodeName"].join(""), ["claude", "CodeTools"].join("")].join("|")),
	},
	{
		rule: "claude-code-client-id",
		re: new RegExp([["9d1c250a", "-e61b-44d9-88ed-5944d1962f5e"].join(""), ["OWQx", "YzI1MGEt"].join("")].join("|")),
	},
	{
		rule: "vscode-copilot-client-id",
		re: new RegExp([["Iv1\\.", "b507a08c87ecfe98"].join(""), ["SXYx", "LmI1MDdh"].join("")].join("|")),
	},
	{
		rule: "vscode-copilot-headers",
		re: new RegExp(
			[
				["GitHub", "CopilotChat/"].join(""),
				["Editor", "-Version"].join(""),
				["Editor", "-Plugin-Version"].join(""),
				["vscode", "-chat"].join(""),
			].join("|"),
		),
	},
	{
		rule: "codex-cli-client",
		re: new RegExp(
			[
				["app_", "EMoamEEZ73f0CkXaXp7hrann"].join(""),
				["codex_", "cli_simplified_flow"].join(""),
				["codex_", "cli_rs"].join(""),
			].join("|"),
		),
	},
	{
		rule: "google-cli-client",
		re: new RegExp(
			[
				["681255", "809395-"].join(""),
				["Njgx", "MjU1ODA5Mzk1"].join(""),
				["107100", "6060591-"].join(""),
				["MTA3", "MTAwNjA2MDU5MS"].join(""),
				["GOC", "SPX-"].join(""),
				["R09D", "U1BY"].join(""),
			].join("|"),
		),
	},
	{
		rule: "google-ide-impersonation",
		re: new RegExp(
			[
				["vscode_", "cloudshelleditor"].join(""),
				["google-api-", "nodejs-client/"].join(""),
				["gl-", "node/"].join(""),
				["anti", "gravity/"].join(""),
				["You are ", "Antigravity"].join(""),
			].join("|"),
		),
	},
];

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".mjs", ".cjs", ".json"]);

const SKIP_DIR_PARTS = [
	"/node_modules/",
	"/dist/",
	"/.git/",
	"/test/",
	"/tests/",
	"/__tests__/",
	"/fixtures/",
	"/release/",
	"/releases/",
];

function hasScannedExtension(posixPath) {
	for (const ext of SOURCE_EXTENSIONS) {
		if (posixPath.endsWith(ext)) return true;
	}
	return false;
}

export function shouldSkipPath(posixPath) {
	const normalized = posixPath.replaceAll("\\", "/");
	const p = `/${normalized}`;
	if (p.endsWith("/check-vendor-identity.mjs")) return true;
	if (!normalized.startsWith("apps/") && !normalized.startsWith("packages/")) return true;
	if (!hasScannedExtension(normalized)) return true;
	if (/\.(?:test|node-test)\.[^/]+$/u.test(normalized)) return true;
	return SKIP_DIR_PARTS.some((part) => p.includes(part));
}

export function findVendorIdentityViolations(files) {
	const violations = [];
	for (const { path, text } of files) {
		const normalized = path.replaceAll("\\", "/");
		if (shouldSkipPath(normalized)) continue;
		const lines = text.split(/\r?\n/);
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			for (const { rule, re } of RULES) {
				if (re.test(line)) {
					violations.push({ path: normalized, line: i + 1, rule });
				}
			}
		}
	}
	return violations;
}

export function collectTargets({ stagedOnly = false, files = [] } = {}) {
	if (stagedOnly) {
		return stagedFiles()
			.map((f) => join(repoRoot, f))
			.filter((f) => existsSync(f) && !isBinaryLike(f) && !shouldSkipPath(rel(f)));
	}
	if (files.length > 0) {
		return files
			.map((file) => join(repoRoot, file))
			.filter((file) => existsSync(file) && !isBinaryLike(file) && !shouldSkipPath(rel(file)));
	}
	const roots = ["apps", "packages"].map((d) => join(repoRoot, d));
	const targets = [];
	for (const root of roots) {
		targets.push(...walkFiles(root, { extensions: [...SOURCE_EXTENSIONS] }));
	}
	return targets.filter((f) => !shouldSkipPath(rel(f)) && !isBinaryLike(f));
}

export function main(args = process.argv.slice(2)) {
	const stagedOnly = args.includes("--staged");
	const files = args.filter((arg) => arg !== "--staged");
	const targets = collectTargets({ stagedOnly, files });
	const inputs = [];

	for (const file of targets) {
		let text;
		try {
			text = readText(file);
		} catch {
			continue;
		}
		if (text.length > 2_000_000) continue;
		inputs.push({ path: rel(file), text });
	}

	const violations = findVendorIdentityViolations(inputs);
	if (violations.length === 0) {
		const scope = stagedOnly ? ", staged" : files.length > 0 ? ", selected" : "";
		ok(`[vendor-identity] ok (${targets.length} file(s)${scope})`);
		return 0;
	}
	for (const v of violations) {
		fail(`[vendor-identity] ${v.path}:${v.line}: ${v.rule}`);
	}
	fail(`[vendor-identity] ${violations.length} violation(s) found`);
	return 1;
}

if (isDirectRun(import.meta.url)) {
	process.exit(main());
}
