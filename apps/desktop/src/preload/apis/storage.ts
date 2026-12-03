import type { IpcRenderer } from "electron";
import type { DesktopApi } from "../api.js";

export function createStorageApi(ipc: IpcRenderer): Pick<DesktopApi, "storage"> {
	return {
		storage: {
			scan: () => ipc.invoke("vetta:storage:scan"),
			getLastScan: () => ipc.invoke("vetta:storage:get-last-scan"),
			clean: (ids) => ipc.invoke("vetta:storage:clean", ids),
			trashOwner: (path) => ipc.invoke("vetta:storage:trash-owner", path),
		},
	};
}
