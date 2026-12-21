export interface DesktopAppLifecycleApi {
	reportRendererBootPainted(): void;
	reportRendererContentPainted(): void;
	whenReady(): Promise<void>;
	setRendererSuspensionBlocked(blocked: boolean): void;
	reportRendererIpcReady(): void;
}
