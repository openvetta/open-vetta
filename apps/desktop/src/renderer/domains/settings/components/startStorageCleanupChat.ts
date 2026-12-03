import { i18n } from "@shared/i18n";
import { activeSessionAtom, openSessionFnRef, sendMessageFnRef } from "@shared/store/atoms";
import { getDefaultStore } from "jotai";
import { enqueueSettingsAssistJob } from "../ai-assist/assistJobQueue";

/** 新建对话并请 Vetta 先扫描、列清单；删除仍要经过应用的审批框。返回 false 表示宿主还没准备好。 */
export function startStorageCleanupChat(cwd: string): boolean {
	if (!cwd || !openSessionFnRef.current || !sendMessageFnRef.current) return false;
	enqueueSettingsAssistJob(async () => {
		const previous = getDefaultStore().get(activeSessionAtom)?.runtimeId;
		await openSessionFnRef.current?.(cwd, undefined, undefined, { navigateBeforeCreate: true });
		const current = getDefaultStore().get(activeSessionAtom)?.runtimeId;
		// 创建失败时会话页已显示错误；不能把这条消息发进用户原来的会话。
		if (!current || current === previous) return;
		await sendMessageFnRef.current?.(i18n.t("settings:storage.assistMessage"), {
			metadata: {
				settingsAssistInstruction: i18n.t("settings:storage.assistInstruction"),
				settingsAssistTabId: "storage",
			},
			settingsAssistTabId: "storage",
		});
	});
	return true;
}
