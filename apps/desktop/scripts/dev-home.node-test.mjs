import assert from "node:assert/strict";
import test from "node:test";
import { resolveDevHomeEnvironment } from "./dev-home.mjs";
import { resolveDevPluginIds } from "./run-dev-electron.mjs";

const allPlugins = () => ({ pluginIds: new Set(["git", "browser"]) });

test("dev:home uses the real data root and hot-reloads every bundled plugin", () => {
	const environment = resolveDevHomeEnvironment([], {});
	assert.equal(environment.VETTA_CONFIG_DIR, ".vetta");
	assert.equal(resolveDevPluginIds(environment, allPlugins), "browser,git");
});

test("dev:home --pure hot-reloads no plugin, whatever the shell has set", () => {
	const environment = resolveDevHomeEnvironment(["--pure"], {
		VETTA_PLUGIN_DEV: "git",
		VETTA_PLUGIN_DEV_ROOTS: "/work/plugin",
	});
	assert.equal(environment.VETTA_CONFIG_DIR, ".vetta");
	assert.equal(resolveDevPluginIds(environment, allPlugins), "");
	assert.equal(environment.VETTA_PLUGIN_DEV_ROOTS, "");
});

test("dev:home rejects a mistyped option instead of starting without it", () => {
	assert.throws(() => resolveDevHomeEnvironment(["--pur"], {}), /--pur/);
});
