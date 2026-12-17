import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { DesktopApi } from "./api.js";
import { createAbilitiesApi } from "./apis/abilities.js";
import { createActionApprovalApi } from "./apis/action-approval.js";
import { createAgentProfilesApi } from "./apis/agent-profiles.js";
import { createAgentTeamRetirementApi } from "./apis/agent-team-retirement.js";
import { createAgentTeamsApi } from "./apis/agent-teams.js";
import { createAppIconApi } from "./apis/app-icon.js";
import { createAppLifecycleApi } from "./apis/app-lifecycle.js";
import { createAppMonitorApi } from "./apis/app-monitor.js";
import { createAppshotApi } from "./apis/appshot.js";
import { createBatchTasksApi } from "./apis/batch-tasks.js";
import { createBrowserCaptureApi } from "./apis/browser-capture.js";
import { createConversationTagsApi } from "./apis/conversation-tags.js";
import { createDownloadsApi } from "./apis/downloads.js";
import { createI18nApi } from "./apis/i18n.js";
import { createImApi } from "./apis/im.js";
import { createMarkdownApi } from "./apis/markdown.js";
import { createMessageAnnotationsApi } from "./apis/message-annotations.js";
import { createNotificationApi } from "./apis/notification.js";
import { createPetApi } from "./apis/pet.js";
import { createPluginsApi } from "./apis/plugins.js";
import { createProjectApi } from "./apis/project.js";
import { createRemotePairingApi } from "./apis/remote-pairing.js";
import { createRuntimeConfigurationApi } from "./apis/runtime-configuration.js";
import { createSchedulerApi } from "./apis/scheduler.js";
import { createSessionApi } from "./apis/session.js";
import { createSessionArchivesApi } from "./apis/session-archives.js";
import { createSessionPinsApi } from "./apis/session-pins.js";
import { createSpeechInputApi } from "./apis/speech-input.js";
import { createSshApi } from "./apis/ssh.js";
import { createStorageApi } from "./apis/storage.js";
import { createSystemApi } from "./apis/system.js";
import { createTerminalApi } from "./apis/terminal.js";
import { createThemesApi } from "./apis/themes.js";
import { createUiZoomApi } from "./apis/ui-zoom.js";
import { createWebhookApi } from "./apis/webhook.js";
import { createWorktreesApi } from "./apis/worktrees.js";
import { createHostAccessGate } from "./host-access.js";
import { createUserActivityReporter, USER_ACTIVITY_CHANNEL } from "./user-activity.js";

const reportUserActivity = createUserActivityReporter(() => ipcRenderer.send(USER_ACTIVITY_CHANNEL)).report;

for (const eventName of ["keydown", "mousedown", "mousemove", "touchstart", "wheel"] as const) {
	window.addEventListener(eventName, reportUserActivity, { capture: true, passive: true });
}

const rawApi: Omit<DesktopApi, "hostAccess"> = {
	...createBrowserCaptureApi(ipcRenderer),
	...createMessageAnnotationsApi(ipcRenderer),
	...createAbilitiesApi(ipcRenderer),
	...createMarkdownApi(ipcRenderer),
	...createAgentProfilesApi(ipcRenderer),
	...createAgentTeamsApi(ipcRenderer),
	...createAgentTeamRetirementApi(ipcRenderer),
	...createActionApprovalApi(ipcRenderer),
	...createAppLifecycleApi(ipcRenderer),
	...createAppMonitorApi(ipcRenderer),
	...createSessionApi(ipcRenderer),
	...createSpeechInputApi(ipcRenderer),
	...createImApi(ipcRenderer),
	...createDownloadsApi(ipcRenderer),
	...createBatchTasksApi(ipcRenderer),
	...createSchedulerApi(ipcRenderer),
	...createWebhookApi(ipcRenderer),
	...createNotificationApi(ipcRenderer),
	...createPluginsApi(ipcRenderer, webUtils),
	...createThemesApi(ipcRenderer),
	...createPetApi(ipcRenderer),
	...createConversationTagsApi(ipcRenderer),
	...createSessionArchivesApi(ipcRenderer),
	...createSessionPinsApi(ipcRenderer),
	...createWorktreesApi(ipcRenderer),
	...createProjectApi(ipcRenderer),
	...createSshApi(ipcRenderer),
	...createStorageApi(ipcRenderer),
	...createTerminalApi(ipcRenderer),
	...createRuntimeConfigurationApi(ipcRenderer),
	remotePairing: createRemotePairingApi(ipcRenderer),
	...createAppshotApi(ipcRenderer),
	...createI18nApi(ipcRenderer),
	...createUiZoomApi(ipcRenderer),
	...createAppIconApi(ipcRenderer),
	...createSystemApi(ipcRenderer, webUtils),
};

const hostGate = createHostAccessGate(rawApi);
const api: DesktopApi = {
	hostAccess: hostGate.hostAccess,
	...hostGate.api,
};

contextBridge.exposeInMainWorld("vetta", api);
