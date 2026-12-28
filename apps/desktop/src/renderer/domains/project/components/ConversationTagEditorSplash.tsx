import { ConversationTagEditorSplashView } from "@vetta-org/theme-ui/project/ConversationTagEditorSplashView";
import { useConversationTagEditorModel } from "../hooks/useConversationTagEditorModel";

export function ConversationTagEditorSplash(): JSX.Element {
	return <ConversationTagEditorSplashView {...useConversationTagEditorModel()} />;
}
