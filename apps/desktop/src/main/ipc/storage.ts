import { ipcMain } from "electron";
import { getDesktopStorageService } from "../storage/host.js";

const STORAGE_CHANNELS = {
	SCAN: "vetta:storage:scan",
	GET_LAST_SCAN: "vetta:storage:get-last-scan",
	CLEAN: "vetta:storage:clean",
	TRASH_OWNER: "vetta:storage:trash-owner",
} as const;

export function registerStorageIpc(): () => void {
	ipcMain.handle(STORAGE_CHANNELS.SCAN, () => getDesktopStorageService().scan());
	ipcMain.handle(STORAGE_CHANNELS.GET_LAST_SCAN, () => getDesktopStorageService().getLastScan());
	ipcMain.handle(STORAGE_CHANNELS.CLEAN, (_event, ids: unknown) => {
		if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string")) {
			throw new Error("Invalid storage item ids");
		}
		return getDesktopStorageService().clean(ids, "settings");
	});
	ipcMain.handle(STORAGE_CHANNELS.TRASH_OWNER, (_event, path: unknown) => {
		if (typeof path !== "string") throw new Error("Invalid storage owner path");
		return getDesktopStorageService().trashOwner(path);
	});
	return () => {
		for (const channel of Object.values(STORAGE_CHANNELS)) ipcMain.removeHandler(channel);
	};
}
