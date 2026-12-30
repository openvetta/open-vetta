import { ipcMain } from "electron";
import { listActiveSponsors } from "../sponsors/sponsor-host.js";

export function registerSponsorsIpc(): () => void {
	ipcMain.handle("vetta:sponsors:list", () => listActiveSponsors());
	return () => ipcMain.removeHandler("vetta:sponsors:list");
}
