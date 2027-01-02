/** A "provider/modelId" key taken apart. */
export interface ModelKeyParts {
	readonly provider: string;
	readonly modelId: string;
}

/**
 * Every way to read a model key as provider + model ID, shortest provider first.
 * Both halves may contain "/" (a provider can be named after its URL), so the key
 * alone does not tell where the provider ends; only the configured models do.
 */
export function modelKeySplits(modelKey: string): readonly ModelKeyParts[] {
	const splits: ModelKeyParts[] = [];
	for (let slash = modelKey.indexOf("/"); slash >= 0; slash = modelKey.indexOf("/", slash + 1)) {
		if (slash > 0 && slash < modelKey.length - 1) {
			splits.push({ provider: modelKey.slice(0, slash), modelId: modelKey.slice(slash + 1) });
		}
	}
	return splits;
}

/** Looks a model up by key, trying each possible split until `find` knows one. */
export function findByModelKey<T>(
	modelKey: string,
	find: (provider: string, modelId: string) => T | undefined,
): T | undefined {
	for (const { provider, modelId } of modelKeySplits(modelKey)) {
		const found = find(provider, modelId);
		if (found !== undefined) return found;
	}
	return undefined;
}

/**
 * Splits a model key against the configured providers. A provider listing the model wins,
 * then one that lists no models (it accepts any ID), then any configured provider.
 * Without a configured match the key splits at its first "/"; undefined means malformed.
 */
export function splitModelKey(
	modelKey: string,
	providers: Readonly<Record<string, { readonly models?: readonly { readonly id: string }[] }>> | null | undefined,
): ModelKeyParts | undefined {
	const splits = modelKeySplits(modelKey);
	const configured = splits.filter(({ provider }) => providers && Object.hasOwn(providers, provider));
	const modelsOf = (provider: string) => providers?.[provider]?.models ?? [];
	return (
		configured.find(({ provider, modelId }) => modelsOf(provider).some(({ id }) => id === modelId)) ??
		configured.find(({ provider }) => modelsOf(provider).length === 0) ??
		configured[0] ??
		splits[0]
	);
}
