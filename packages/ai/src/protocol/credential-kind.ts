/** Anthropic 订阅（Claude Pro/Max）OAuth 访问令牌的前缀；这种令牌只发给 Anthropic 自己的客户端。 */
const ANTHROPIC_SUBSCRIPTION_TOKEN_PREFIX = "sk-ant-oat";

export function isAnthropicSubscriptionToken(credential: string): boolean {
	return credential.trim().startsWith(ANTHROPIC_SUBSCRIPTION_TOKEN_PREFIX);
}
