import { languageAtom, type PluginI18nEntry, pluginI18nByIdAtom } from "@shared/store/atoms";
import { useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";
import type { AgentProfile } from "@/shared/agent-profiles";

/**
 * 按当前界面语言解析插件提供的名称与描述。
 *
 * 档案里的 `name`/`description` 是主进程按界面语言落盘的字面量，模型看到的也是它；切语言后主进程
 * 会重铺，在那之前界面按 `source` 上的语言包 key 现场查表，不必等。查不到（插件没加载、语言包缺这条）
 * 就沿用字面量，比露出 key 强。没有可换的内容时原样返回同一个对象，下游的 memo 不会因此失效。
 */
export function localizeAgentProfile(
	profile: AgentProfile,
	locale: string,
	catalogs: Readonly<Record<string, PluginI18nEntry>>,
): AgentProfile {
	const source = profile.source;
	if (!source?.nameKey && !source?.descriptionKey) return profile;
	const catalog = catalogs[source.pluginId]?.locales[locale];
	if (!catalog) return profile;
	const name = (source.nameKey && catalog[source.nameKey]) || profile.name;
	const description = (source.descriptionKey && catalog[source.descriptionKey]) || profile.description;
	if (name === profile.name && description === profile.description) return profile;
	return { ...profile, name, description };
}

/** 没有任何一份被换掉时返回同一个数组。 */
export function localizeAgentProfiles(
	profiles: readonly AgentProfile[],
	locale: string,
	catalogs: Readonly<Record<string, PluginI18nEntry>>,
): readonly AgentProfile[] {
	const localized = profiles.map((profile) => localizeAgentProfile(profile, locale, catalogs));
	return localized.some((profile, index) => profile !== profiles[index]) ? localized : profiles;
}

/**
 * 界面展示用的档案列表：切换语言、插件语言包到位时自动重算。
 *
 * 只用于渲染。不要把结果写回会发往主进程的数据里：主进程侧的字面量由它自己按语言重铺。
 */
export function useLocalizedAgentProfiles(
	profiles: readonly AgentProfile[] | undefined,
): readonly AgentProfile[] | undefined {
	const locale = useAtomValue(languageAtom);
	const catalogs = useAtomValue(pluginI18nByIdAtom);
	return useMemo(
		() => (profiles ? localizeAgentProfiles(profiles, locale, catalogs) : undefined),
		[catalogs, profiles, locale],
	);
}

/** 命令式场景（effect 里拉到档案再用）拿的解析函数；语言变化时函数身份随之改变。 */
export function useAgentProfileLocalizer(): (profile: AgentProfile) => AgentProfile {
	const locale = useAtomValue(languageAtom);
	const catalogs = useAtomValue(pluginI18nByIdAtom);
	return useCallback((profile) => localizeAgentProfile(profile, locale, catalogs), [catalogs, locale]);
}
