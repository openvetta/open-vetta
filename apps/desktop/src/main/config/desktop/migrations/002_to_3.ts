import type { ConfigRecord, VersionedConfigMigration } from "@vetta/toolkit/versioned-config";

export const migrateDesktopConfigV2ToV3: VersionedConfigMigration = {
	fromVersion: 2,
	toVersion: 3,
	migrate(config: ConfigRecord): ConfigRecord {
		const raw = config.defaultExecutionMode;
		if (raw === "sandbox") return { ...config, executionModeDefaultSource: "user" };
		if (raw === "full-access") return { ...config, executionModeDefaultSource: "legacy-unconfirmed" };
		return { ...config, defaultExecutionMode: "sandbox", executionModeDefaultSource: "factory" };
	},
};
