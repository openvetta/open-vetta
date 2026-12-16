// @vitest-environment jsdom

import {
	__PluginI18nContext,
	ModelPicker,
	useActiveConversation,
	useConversationMessages,
	usePromptAttachment,
	useSidebarState,
	useTranslation,
} from "@vetta-org/plugin-sdk";
import { act, render, renderHook, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { createLocaleStore } from "./locale-store";
import type { NativeBridge } from "./native-bridge";
import { installSdkHostBridge } from "./sdk-host-bridge";

function install() {
	const locale = createLocaleStore("en");
	const bridge = { sendPrompt: vi.fn().mockResolvedValue({ status: "sent" }) } as unknown as NativeBridge;
	installSdkHostBridge({ locale, bridge });
	return { locale };
}

describe("SDK host bridge on mobile", () => {
	it("gives plugin components the language native sent and re-renders them when it changes", () => {
		const { locale } = install();
		const wrapper = ({ children }: { children: React.ReactNode }) => (
			<__PluginI18nContext.Provider
				value={{ locales: { en: { greeting: "Hello" }, zh: { greeting: "你好" } }, defaultLocale: "en" }}
			>
				{children}
			</__PluginI18nContext.Provider>
		);
		const { result } = renderHook(() => useTranslation(), { wrapper });
		expect(result.current.t("greeting")).toBe("Hello");

		act(() => locale.set("zh"));

		expect(result.current.locale).toBe("zh");
		expect(result.current.t("greeting")).toBe("你好");
	});

	it("shows an empty conversation: no id, no messages, nothing attached, no sidebar", () => {
		install();

		const conversation = renderHook(() => useActiveConversation());
		const messages = renderHook(() => useConversationMessages());
		const attachment = renderHook(() => usePromptAttachment());
		const sidebar = renderHook(() => useSidebarState());

		expect(conversation.result.current).toMatchObject({ id: null, cwd: null, isStreaming: false });
		expect(messages.result.current).toEqual([]);
		expect(attachment.result.current).toBeNull();
		expect(sidebar.result.current).toEqual({ collapsed: false, narrow: true, visible: false });
	});

	it("returns the same objects on every render, so effects keyed on them do not loop", () => {
		install();

		const { result, rerender } = renderHook(() => ({ conversation: useActiveConversation(), messages: useConversationMessages() }));
		const first = result.current;
		rerender();

		expect(result.current.conversation).toBe(first.conversation);
		expect(result.current.messages).toBe(first.messages);
	});

	it("renders the host model picker as nothing", () => {
		install();

		const props = {} as ComponentProps<typeof ModelPicker>;
		const { container } = render(<ModelPicker {...props} />);

		expect(container.innerHTML).toBe("");
		expect(screen.queryByRole("button")).toBeNull();
	});
});
