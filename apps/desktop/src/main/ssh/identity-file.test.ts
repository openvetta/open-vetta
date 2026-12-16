import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hasOverlyOpenPermissions, inspectIdentityFile } from "./identity-file.js";

const posixOnly = process.platform === "win32" ? it.skip : it;

describe("hasOverlyOpenPermissions", () => {
	it("只有属主可访问才合格", () => {
		expect(hasOverlyOpenPermissions(0o600)).toBe(false);
		expect(hasOverlyOpenPermissions(0o400)).toBe(false);
		expect(hasOverlyOpenPermissions(0o640)).toBe(true);
		expect(hasOverlyOpenPermissions(0o604)).toBe(true);
	});
});

describe("inspectIdentityFile", () => {
	let dir: string;

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), "vetta-identity-"));
	});

	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	it("可读的普通私钥文件返回 ok，并给出解析后的路径", async () => {
		const key = join(dir, "id_ed25519");
		await writeFile(key, "PRIVATE KEY");
		await chmod(key, 0o600);

		const result = await inspectIdentityFile(key);
		expect(result).toEqual({ ok: true, resolvedPath: key });
	});

	posixOnly("权限过宽只作警告，不影响 ok", async () => {
		const key = join(dir, "id_rsa");
		await writeFile(key, "PRIVATE KEY");
		await chmod(key, 0o644);

		const result = await inspectIdentityFile(key);
		expect(result.ok).toBe(true);
		expect(result.warning).toBe("permissions-too-open");
		expect(result.error).toBeUndefined();
	});

	posixOnly("没有读权限的文件判为不可读", async () => {
		const key = join(dir, "locked");
		await writeFile(key, "PRIVATE KEY");
		await chmod(key, 0o000);

		const result = await inspectIdentityFile(key);
		expect(result.ok).toBe(false);
		expect(result.error).toBe("unreadable");
	});

	it("不存在 / 不是文件 / 空路径 / 含 NUL 字符分别给出对应错误", async () => {
		await expect(inspectIdentityFile(join(dir, "missing"))).resolves.toMatchObject({
			ok: false,
			error: "not-found",
		});

		const subdir = join(dir, "folder");
		await mkdir(subdir);
		await expect(inspectIdentityFile(subdir)).resolves.toMatchObject({
			ok: false,
			error: "not-a-file",
		});

		await expect(inspectIdentityFile("   ")).resolves.toMatchObject({ ok: false, error: "empty" });
		await expect(inspectIdentityFile(`${join(dir, "key")}\0tail`)).resolves.toMatchObject({
			ok: false,
			error: "invalid",
		});
	});

	it("支持 ~ 写法，并保留路径中的空格与 Unicode", async () => {
		const sshDir = join(dir, ".ssh");
		await mkdir(sshDir);
		const key = join(sshDir, "id_ed25519 key 密钥");
		await writeFile(key, "PRIVATE KEY");

		await expect(inspectIdentityFile("~/.ssh/id_ed25519 key 密钥", { homeDir: dir })).resolves.toMatchObject({
			ok: true,
			resolvedPath: key,
		});
		await expect(inspectIdentityFile(`"${key}"`)).resolves.toMatchObject({ ok: true, resolvedPath: key });
	});

	it("目录中的私钥名包含 shell 元字符时路径保持原样", async () => {
		const key = join(dir, "key $HOME; whoami.pem");
		await writeFile(key, "PRIVATE KEY");

		const result = await inspectIdentityFile(key);
		expect(result.ok).toBe(true);
		expect(result.resolvedPath).toBe(key);
	});

	posixOnly("含符号链接与 .. 的路径不提前折叠，与操作系统实际解析保持一致", async () => {
		const realParent = join(dir, "real-root");
		const realTarget = join(realParent, "nested");
		const sshDir = join(dir, ".ssh");
		await mkdir(realTarget, { recursive: true });
		await mkdir(sshDir, { recursive: true });
		// 只在真实目标的父目录下放私钥；若提前词法折叠会落到 `.ssh/key`（不存在）。
		await writeFile(join(realParent, "key"), "PRIVATE KEY");
		await chmod(join(realParent, "key"), 0o600);
		await symlink(realTarget, join(sshDir, "link"));

		const viaTilde = await inspectIdentityFile("~/.ssh/link/../key", { homeDir: dir });
		expect(viaTilde).toEqual({ ok: true, resolvedPath: `${dir}/.ssh/link/../key` });

		const absWithDotDot = `${dir}/.ssh/link/../key`;
		const viaAbsolute = await inspectIdentityFile(absWithDotDot, { homeDir: dir });
		expect(viaAbsolute).toEqual({ ok: true, resolvedPath: absWithDotDot });
	});
});
