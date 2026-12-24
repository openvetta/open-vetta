import { createCodingAgentCodingToolResultPolicy } from "@vetta/coding-agent/composition";
import { createMcpToolResultPolicy, type McpToolResultPolicy } from "@vetta/runtime-mcp";
import {
	createNodeResultArtifactStorage,
	type NodeSessionArtifactStore,
	nodeResultArtifactRoots,
} from "@vetta/runtime-node/host";
import type { CodingToolResultPolicy } from "@vetta/runtime-tools";

export interface DesktopResultArtifactRuntime {
	readonly codingToolResultPolicy: CodingToolResultPolicy;
	readonly mcpToolResultPolicy: McpToolResultPolicy;
	readonly sessionArtifactCleaner: NodeSessionArtifactStore;
}

export function createDesktopResultArtifactRuntime(agentDir: string): DesktopResultArtifactRuntime {
	const storage = createNodeResultArtifactStorage(nodeResultArtifactRoots(agentDir));
	return {
		codingToolResultPolicy: createCodingAgentCodingToolResultPolicy({ artifactStore: storage.coding }),
		mcpToolResultPolicy: createMcpToolResultPolicy({ artifactStore: storage.mcp }),
		sessionArtifactCleaner: storage.cleaner,
	};
}
