// Dock 图标插件（VettaDockTile.docktileplugin）的 macOS 签名。
//
// electron-builder 的签名器按路径前缀整段忽略 Contents/PlugIns（它把这当作 MAS 的
// 插件目录，见 app-builder-lib/out/mac/MacTargetHelper.js 的 ignore），所以这个
// bundle 只留着链接器给的 ad-hoc 签名，公证会以「不是有效的 Developer ID 签名、
// 没有安全时间戳」拒收。mac.binaries 也走同一个忽略判定，补签不进去。
//
// 因此由 afterPack 在主程序签名之前自己签：证书取 workflow 交给 electron-builder 的
// 同一份 CSC_LINK / CSC_KEY_PASSWORD，签完删掉临时钥匙串。afterPack 之后 electron-builder
// 才签主程序，届时插件已经是有效签名，会被正常封进主程序的签名里。

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PLUGIN_BUNDLE_NAME = "VettaDockTile.docktileplugin";
const DEVELOPER_ID_PREFIX = "Developer ID Application: ";

/** 从 `security find-identity -p codesigning` 的输出里取 Developer ID 身份。
 *
 * 不用 `-v`：它只列受信任的身份，而临时钥匙串里通常没有 Apple 的中间证书，
 * 身份会被标成 CSSMERR_TP_NOT_TRUSTED。签名本身不需要本机信任链，公证由
 * Apple 按自己的根证书校验，所以这里接受未受信任的身份。
 */
export function parseDeveloperIdIdentity(output) {
	for (const line of String(output ?? "").split("\n")) {
		const match = /^\s*\d+\)\s+[0-9A-Fa-f]{40}\s+"(.+?)"(?:\s+\([^)]*\))?\s*$/.exec(line);
		if (match?.[1].startsWith(DEVELOPER_ID_PREFIX)) return match[1];
	}
	return undefined;
}

/**
 * CSC_LINK 可能是 p12 路径，也可能是 base64 编码的 p12。返回可直接喂给 security import 的路径。
 */
export function resolveCertificateFile(link, scratchDir) {
	if (!link) return undefined;
	if (existsSync(link)) return link;
	const decoded = Buffer.from(link, "base64");
	if (decoded.length === 0) return undefined;
	const path = join(scratchDir, "signing.p12");
	writeFileSync(path, decoded, { mode: 0o600 });
	return path;
}

function security(args) {
	return execFileSync("/usr/bin/security", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

/**
 * 在主程序签名之前给 Dock 图标插件补上 Effective 的 Developer ID + 安全时间戳签名。
 * 没有签名凭据（本地未签名构建）时什么都不做。
 */
export async function signDockTilePlugin(context) {
	if (context.electronPlatformName !== "darwin") return;

	const scratchDir = mkdtempSync(join(tmpdir(), "vetta-dock-tile-sign-"));
	try {
		const certificatePath = resolveCertificateFile(process.env.CSC_LINK, scratchDir);
		if (!certificatePath) {
			console.log("[dock-tile-sign] no signing credentials, keeping the unsigned plugin");
			return;
		}

		const bundlePath = join(context.appOutDir, "Vetta.app", "Contents", "PlugIns", PLUGIN_BUNDLE_NAME);
		if (!existsSync(bundlePath)) {
			throw new Error(`[dock-tile-sign] missing plugin bundle: ${bundlePath}`);
		}

		const keychainPath = join(scratchDir, "signing.keychain");
		const keychainPassword = randomBytes(24).toString("base64");
		security(["create-keychain", "-p", keychainPassword, keychainPath]);
		security(["set-keychain-settings", keychainPath]);
		security(["unlock-keychain", "-p", keychainPassword, keychainPath]);
		security([
			"import",
			certificatePath,
			"-k",
			keychainPath,
			"-P",
			process.env.CSC_KEY_PASSWORD ?? "",
			"-T",
			"/usr/bin/codesign",
			"-T",
			"/usr/bin/productbuild",
		]);
		security(["set-key-partition-list", "-S", "apple-tool:,apple:", "-s", "-k", keychainPassword, keychainPath]);

		const identity = parseDeveloperIdIdentity(
			security(["find-identity", "-p", "codesigning", keychainPath]),
		);
		if (!identity) {
			throw new Error("[dock-tile-sign] no Developer ID Application identity in the signing keychain");
		}

		execFileSync(
			"/usr/bin/codesign",
			[
				"--sign",
				identity,
				"--force",
				"--timestamp",
				"--options",
				"runtime",
				"--keychain",
				keychainPath,
				bundlePath,
			],
			{ stdio: "inherit" },
		);
		console.log(`[dock-tile-sign] signed ${PLUGIN_BUNDLE_NAME}`);
	} finally {
		rmSync(scratchDir, { recursive: true, force: true });
	}
}
