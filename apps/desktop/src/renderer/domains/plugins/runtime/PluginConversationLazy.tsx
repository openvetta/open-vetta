import type {
	ConversationComposerProps,
	ConversationMessagesProps,
	ConversationProps,
} from "@vetta-org/plugin-sdk";
import { type ComponentType, lazy, Suspense } from "react";

/**
 * host bridge 在启动时就装好，而输入框与消息流牵着整个对话域：用到时才加载，
 * 也避免 bridge 与对话域互相 import。
 */
const load = () => import("./PluginConversationView");

function deferred<Props extends object>(Component: ComponentType<Props>): ComponentType<Props> {
	return function DeferredConversationPart(props: Props): JSX.Element {
		return (
			<Suspense fallback={null}>
				<Component {...props} />
			</Suspense>
		);
	};
}

export const PluginConversation = deferred<ConversationProps>(
	lazy(async () => ({ default: (await load()).PluginConversation })),
);
export const PluginConversationMessages = deferred<ConversationMessagesProps>(
	lazy(async () => ({ default: (await load()).PluginConversationMessages })),
);
export const PluginConversationComposer = deferred<ConversationComposerProps>(
	lazy(async () => ({ default: (await load()).PluginConversationComposer })),
);
