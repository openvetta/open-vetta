import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { resolveUpdatePublishConfig } from "./resolve-update-publish-config.mjs";
import { applyWindowsVersionLayout, createWindowsVersionLayout, validateLayoutVersion } from "./windows-version-layout.mjs";

test("createWindowsVersionLayout keeps launcher, pointer, and NSIS compatibility directory at root", async () => {
	const directory = await mkdtemp(join(tmpdir(), "vetta-version-layout-"));
	await mkdir(join(directory, "resources"), { recursive: true });
	await writeFile(join(directory, "Vetta.exe"), "electron");
	await writeFile(join(directory, "resources", "app.asar"), "asar");
	const launcherPath = join(directory, "VettaLauncher.exe");
	await writeFile(launcherPath, "launcher");

	await createWindowsVersionLayout(directory, "1.2.3", launcherPath);

	assert.equal(await readFile(join(directory, "Vetta.exe"), "utf8"), "launcher");
	assert.equal(await readFile(join(directory, "versions", "1.2.3", "Vetta.exe"), "utf8"), "electron");
	assert.equal((await stat(join(directory, "resources"))).isDirectory(), true);
	assert.deepEqual(JSON.parse(await readFile(join(directory, "current.json"), "utf8")), { version: "1.2.3" });
});

test("the packaged Electron executable is branded, not only the launcher", async () => {
	const directory = await mkdtemp(join(tmpdir(), "vetta-version-layout-"));
	await writeFile(join(directory, "Vetta.exe"), "electron");
	const launcherPath = join(directory, "VettaLauncher.exe");
	await writeFile(launcherPath, "launcher");
	const context = {
		appOutDir: directory,
		outDir: directory,
		arch: 1,
		packager: {
			appInfo: { version: "1.2.3" },
			platformSpecificBuildOptions: {},
			async signAndEditResources(file) {
				await writeFile(file, `branded ${await readFile(file, "utf8")}`);
			},
		},
	};

	await applyWindowsVersionLayout(context, launcherPath);

	assert.equal(await readFile(join(directory, "versions", "1.2.3", "Vetta.exe"), "utf8"), "branded electron");
	// electron-builder brands the root executable itself once afterPack returns.
	assert.equal(await readFile(join(directory, "Vetta.exe"), "utf8"), "launcher");
});

function createPackContext(directory, publish) {
	return {
		appOutDir: directory,
		outDir: directory,
		arch: 1,
		packager: {
			appInfo: { version: "1.2.3" },
			config: publish === undefined ? {} : { publish },
			platformSpecificBuildOptions: {},
			async signAndEditResources() {},
		},
	};
}

async function createPackedOutput() {
	const directory = await mkdtemp(join(tmpdir(), "vetta-version-layout-"));
	await mkdir(join(directory, "resources"), { recursive: true });
	await writeFile(join(directory, "Vetta.exe"), "electron");
	await writeFile(join(directory, "resources", "app.asar"), "asar");
	const launcherPath = join(directory, "VettaLauncher.exe");
	await writeFile(launcherPath, "launcher");
	return { directory, launcherPath };
}

// electron-builder only writes app-update.yml for NSIS/AppX, so the MSI and ZIP built from
// this same directory shipped without it and every update check failed with ENOENT.
test("the version directory carries the updater config every Windows package is built from", async () => {
	const { directory, launcherPath } = await createPackedOutput();
	try {
		const publishConfig = resolveUpdatePublishConfig({
			VETTA_UPDATE_PROVIDER: "generic",
			VETTA_UPDATE_URL: "https://releases.openvetta.com/desktop/test",
		});
		await applyWindowsVersionLayout(createPackContext(directory, [publishConfig]), launcherPath);

		const config = await readFile(join(directory, "versions", "1.2.3", "resources", "app-update.yml"), "utf8");
		assert.match(config, /provider: generic/);
		assert.match(config, /url: https:\/\/releases\.openvetta\.com\/desktop\/test/);
		assert.match(config, /useMultipleRangeRequest: true/);
		assert.match(config, /updaterCacheDirName: vetta-updater/);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("a build without an update source ships no updater config", async () => {
	const { directory, launcherPath } = await createPackedOutput();
	try {
		await applyWindowsVersionLayout(createPackContext(directory), launcherPath);

		await assert.rejects(
			() => stat(join(directory, "versions", "1.2.3", "resources", "app-update.yml")),
			{ code: "ENOENT" },
		);
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test("validateLayoutVersion rejects path traversal", () => {
	assert.throws(() => validateLayoutVersion("../1.2.3"), /invalid version/);
	assert.equal(validateLayoutVersion("1.2.3-beta.1"), "1.2.3-beta.1");
});
