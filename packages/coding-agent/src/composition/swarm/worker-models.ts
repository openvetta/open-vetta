import type { CodingAgentChildSessionParent } from "../subagent/child-session.js";

export type SwarmWorkerModel = ReturnType<CodingAgentChildSessionParent["readModel"]>;

/** How many models an unknown-model error lists before it only gives the total. */
const LISTED_MODELS = 40;

export function swarmModelKey(model: SwarmWorkerModel): string {
	return `${model.provider}/${model.id}`;
}

/** `key` names "provider/id" or a bare id among the models this session can use. */
export function findSwarmWorkerModel(models: readonly SwarmWorkerModel[], key: string): SwarmWorkerModel | undefined {
	return models.find((model) => swarmModelKey(model) === key) ?? models.find((model) => model.id === key);
}

/** The coordinator named a model the session cannot use: say which ones it can, so it can spawn again. */
export function describeUnknownWorkerModel(key: string, models: readonly SwarmWorkerModel[]): string {
	const unknown = `No model "${key}" is available to workers, so no worker was spawned.`;
	if (models.length === 0) return `${unknown} Leave model out so workers use your model, then spawn again.`;
	const keys = models.map(swarmModelKey);
	const shown = keys.slice(0, LISTED_MODELS);
	const count = keys.length > shown.length ? `${shown.length} of ${keys.length}` : `${keys.length}`;
	return `${unknown} Available models (${count}): ${shown.join(", ")}. Pick one of these as "provider/id", or leave model out, then spawn again.`;
}
