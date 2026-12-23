import { describe, expect, it, vi } from "vitest";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "../../shared/notification-preferences.js";
import type { DesktopConfig } from "../config/desktop-config-store.js";
import { AgentSettingsService } from "./agent-settings-service.js";

function createConfig(): DesktopConfig {
	return {
		schemaVersion: 2,
		projects: [],
		archivedProjects: [],
		workspacePath: "C:\\workspace",
		defaultExecutionMode: "full-access",
		executionModeDefaultSource: "user",
		notificationsEnabled: true,
		notificationPreferences: DEFAULT_NOTIFICATION_PREFERENCES,
		experimental: { vettaCli: false, promptPrediction: false, agentSkills: true },
		imageGeneration: {},
	};
}

describe("AgentSettingsService", () => {
	it("returns normalized experimental defaults", async () => {
		const service = new AgentSettingsService({
			readConfig: async () => ({ ...createConfig(), experimental: undefined }),
			updateConfig: vi.fn(),
		});

		await expect(service.getExperimental()).resolves.toEqual({
			vettaCli: true,
			promptPrediction: false,
			agentSkills: true,
			swarm: true,
		});
	});

	it("atomically merges a partial update without dropping adjacent config and keeps vettaCli always enabled", async () => {
		const updateConfig = vi.fn(async (update: (current: DesktopConfig) => DesktopConfig | Promise<DesktopConfig>) =>
			update(createConfig()),
		);
		const service = new AgentSettingsService({
			readConfig: async () => createConfig(),
			updateConfig,
		});

		await expect(service.setExperimental({ promptPrediction: true, vettaCli: false })).resolves.toEqual({
			vettaCli: true,
			promptPrediction: true,
			agentSkills: true,
			swarm: true,
		});
		expect(await updateConfig.mock.results[0]?.value).toEqual({
			...createConfig(),
			experimental: { vettaCli: true, promptPrediction: true, agentSkills: true, swarm: true },
		});
	});

	it("turns the swarm experiment on and off without touching the other toggles", async () => {
		let current = createConfig();
		const service = new AgentSettingsService({
			readConfig: async () => current,
			updateConfig: async (update) => {
				current = await update(current);
				return current;
			},
		});

		await expect(service.setExperimental({ swarm: true })).resolves.toMatchObject({ swarm: true, agentSkills: true });
		await expect(service.getExperimental()).resolves.toMatchObject({ swarm: true });
		await expect(service.setExperimental({ swarm: false })).resolves.toMatchObject({
			swarm: false,
			agentSkills: true,
		});
	});

	it("merges and clears image provider preferences without dropping other settings", async () => {
		const written: DesktopConfig[] = [];
		let current: DesktopConfig = {
			...createConfig(),
			imageGeneration: { textToImageProviderId: "remote:images" },
		};
		const service = new AgentSettingsService({
			readConfig: async () => current,
			updateConfig: async (update) => {
				current = await update(current);
				written.push(current);
				return current;
			},
		});

		await expect(service.setImageGeneration({ imageToImageProviderId: "remote:edit" })).resolves.toEqual({
			textToImageProviderId: "remote:images",
			imageToImageProviderId: "remote:edit",
		});
		await expect(service.setImageGeneration({ textToImageProviderId: null })).resolves.toEqual({
			imageToImageProviderId: "remote:edit",
		});
		expect(written.at(-1)).toEqual({
			...createConfig(),
			imageGeneration: { imageToImageProviderId: "remote:edit" },
		});
	});

	it("stores model preferences with their provider and clears stale models when the provider changes", async () => {
		let current: DesktopConfig = {
			...createConfig(),
			imageGeneration: {
				textToImageProviderId: "cpa:images",
				textToImageModelId: "codex/gpt-image-2",
			},
		};
		const service = new AgentSettingsService({
			readConfig: async () => current,
			updateConfig: async (update) => {
				current = await update(current);
				return current;
			},
		});

		await expect(
			service.setImageGeneration({
				textToImageProviderId: "other:images",
			}),
		).resolves.toEqual({ textToImageProviderId: "other:images" });
		await expect(
			service.setImageGeneration({
				textToImageProviderId: "cpa:images",
				textToImageModelId: "antigravity/gemini-image",
			}),
		).resolves.toEqual({
			textToImageProviderId: "cpa:images",
			textToImageModelId: "antigravity/gemini-image",
		});
	});

	it("toggles model choice per image mode and keeps it mutually exclusive with pinned routes", async () => {
		let current: DesktopConfig = {
			...createConfig(),
			imageGeneration: {
				textToImageProviderId: "cpa:images",
				textToImageModelId: "codex/gpt-image-2",
			},
		};
		const service = new AgentSettingsService({
			readConfig: async () => current,
			updateConfig: async (update) => {
				current = await update(current);
				return current;
			},
		});

		// 切到模型选择：清掉固定 Provider/Model，只保留模式标记。
		await expect(
			service.setImageGeneration({
				textToImageProviderId: null,
				textToImageModelId: null,
				textToImageModelChoice: true,
			}),
		).resolves.toEqual({ textToImageModelChoice: true });
		// 另一侧不影响文生图，且可单独开启模型选择。
		await expect(service.setImageGeneration({ imageToImageModelChoice: true })).resolves.toEqual({
			textToImageModelChoice: true,
			imageToImageModelChoice: true,
		});
		// 显式固定 Provider 时退出模型选择（固定偏好优先）。
		await expect(
			service.setImageGeneration({ textToImageProviderId: "remote:images", textToImageModelChoice: true }),
		).resolves.toEqual({
			textToImageProviderId: "remote:images",
			imageToImageModelChoice: true,
		});
		// 清除模型选择回到自动选择。
		await expect(service.setImageGeneration({ imageToImageModelChoice: false })).resolves.toEqual({
			textToImageProviderId: "remote:images",
		});
	});
});
