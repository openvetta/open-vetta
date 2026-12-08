// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
	NotificationSettingsView,
	type NotificationSettingsViewProps,
} from "@vetta-org/theme-ui/settings";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

function props(overrides: Partial<NotificationSettingsViewProps> = {}): NotificationSettingsViewProps {
	return {
		section: { id: "notifications" },
		sectionTitle: "通知",
		labels: {
			systemNotifications: "系统通知",
			systemNotificationsDescription: "说明",
			soundNotifications: "提示音",
			soundNotificationsDescription: "任务完成时播放提示音",
			soundTiming: "提示音时机",
			soundPicker: "选择提示音",
			soundPickerDescription: "点一下即可试听并换上。",
			close: "关闭",
			scopes: { "background-only": "仅后台", "away-from-session": "离开会话", always: "始终" },
		},
		notificationsEnabled: true,
		soundEnabled: true,
		soundScope: "always",
		soundOptions: [
			{ id: "soft-chime", label: "柔和和弦", description: "最安静的一款", peaks: [20, 80, 40], durationMs: 500 },
			{ id: "crystal-bell", label: "晶莹长铃", description: "泛音绵延", peaks: [90, 50, 10], durationMs: 1400 },
		],
		soundId: "soft-chime",
		soundPlayback: null,
		onNotificationsEnabledChange: vi.fn(),
		onSoundEnabledChange: vi.fn(),
		onSoundScopeChange: vi.fn(),
		onSoundSelect: vi.fn(),
		...overrides,
	};
}

describe("NotificationSettingsView", () => {
	it("lets the user toggle system notifications and sound switch", async () => {
		const user = userEvent.setup();
		const input = props();
		const view = render(<NotificationSettingsView {...input} />);

		const switches = view.getAllByRole("switch");
		await user.click(switches[0] as HTMLElement);
		expect(input.onNotificationsEnabledChange).toHaveBeenCalledWith(false);

		await user.click(switches[1] as HTMLElement);
		expect(input.onSoundEnabledChange).toHaveBeenCalledWith(false);
	});

	it("picks a sound from the stage and hides the picker when sound is disabled", async () => {
		const user = userEvent.setup();
		const input = props();
		const view = render(<NotificationSettingsView {...input} />);

		await user.click(view.getByRole("button", { name: "选择提示音: 柔和和弦" }));
		const sounds = view.getAllByRole("radio");
		expect(sounds.map((sound) => sound.textContent)).toEqual(["柔和和弦", "晶莹长铃"]);
		const lead = view.getByRole("radio", { name: "柔和和弦" });
		expect(lead.getAttribute("aria-checked")).toBe("true");
		expect(document.getElementById(lead.getAttribute("aria-describedby") ?? "")?.textContent).toBe("最安静的一款");
		// The lead takes focus, so arrow keys move through the wheel straight away.
		expect(document.activeElement).toBe(lead);
		await user.keyboard("{ArrowDown}");
		expect(input.onSoundSelect).toHaveBeenLastCalledWith("crystal-bell");

		await user.click(view.getByRole("radio", { name: "晶莹长铃" }));
		expect(input.onSoundSelect).toHaveBeenCalledWith("crystal-bell");
		// The stage stays open so the next sound can be compared right away.
		expect(view.getByRole("radiogroup", { name: "选择提示音" })).toBeTruthy();

		await user.click(view.getByRole("button", { name: "关闭" }));
		view.rerender(<NotificationSettingsView {...input} soundEnabled={false} />);
		expect(view.queryByRole("button", { name: /选择提示音/ })).toBeNull();
		expect(view.queryByText("提示音时机")).toBeNull();
	});

	it("lays sounds out as a grid under the details on a narrow window", async () => {
		vi.stubGlobal(
			"matchMedia",
			vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
		);
		try {
			const user = userEvent.setup();
			const input = props({ soundId: "crystal-bell" });
			const view = render(<NotificationSettingsView {...input} />);

			await user.click(view.getByRole("button", { name: "选择提示音: 晶莹长铃" }));
			const group = view.getByRole("radiogroup", { name: "选择提示音" });
			expect(group.className).toContain("grid");
			const details = view.getByText("泛音绵延");
			// Details come first in reading order: they sit above the grid.
			expect(details.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

			await user.keyboard("{ArrowLeft}");
			expect(input.onSoundSelect).toHaveBeenLastCalledWith("soft-chime");
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
