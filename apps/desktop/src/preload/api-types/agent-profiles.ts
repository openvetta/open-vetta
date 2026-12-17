import type {
	AgentBlueprint,
	AgentProfile,
	CreateAgentProfileInput,
	DeleteAgentProfileInput,
	UpdateAgentProfileInput,
} from "../../shared/agent-profiles.js";

export interface DesktopAgentProfilesApi {
	list(): Promise<readonly AgentProfile[]>;
	listBlueprints(): Promise<readonly AgentBlueprint[]>;
	create(input: CreateAgentProfileInput): Promise<AgentProfile>;
	update(id: string, input: UpdateAgentProfileInput): Promise<AgentProfile>;
	delete(id: string, input: DeleteAgentProfileInput): Promise<void>;
	/** Opens an image picker and returns a URL usable as `<img src>`; undefined when the user cancels. */
	uploadAvatar(): Promise<string | undefined>;
	/**
	 * Main changed the library without the renderer asking: plugin installs, reloads and language switches re-lay
	 * the plugin presets. The event carries no data; call `list()` again.
	 */
	onChanged(listener: () => void): () => void;
}
