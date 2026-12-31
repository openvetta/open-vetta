import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { Button, cn, INPUT_FILL_CLASS, Input, TEXTAREA_FILL_CLASS } from "@vetta-org/ui";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PluginRequest } from "../lib/plugin-creation-request";

/** 文档站按浏览器语言给中文或英文，地址不带语言前缀。 */
export const PLUGIN_DOCS_URL = "https://docs.openvetta.com/plugins/overview/";

/** 每个例子对应一个能放插件的位置，用户顺便知道插件可以出现在哪。 */
const EXAMPLES = [
	{ key: "panel", icon: "icon-[solar--sidebar-minimalistic-linear]" },
	{ key: "page", icon: "icon-[solar--window-frame-linear]" },
	{ key: "card", icon: "icon-[solar--chart-2-linear]" },
	{ key: "preview", icon: "icon-[solar--file-text-linear]" },
] as const;

/** 收下一句想法，交给新对话里的 Agent 去做；这里不问 ID、权限之类的细节。 */
export function CreatePluginStage({
	onStart,
	onCreateSkill,
	onClose,
}: {
	onStart: (request: PluginRequest) => void;
	onCreateSkill: (idea: string) => void;
	onClose: () => void;
}): JSX.Element {
	const { t } = useTranslation(["abilities", "common"]);
	const ideaRef = useRef<HTMLTextAreaElement>(null);
	const [idea, setIdea] = useState("");
	const [name, setName] = useState("");

	return (
		<Dialog.Root
			open
			onOpenChange={(next) => {
				if (!next) onClose();
			}}
		>
			<StageDialogContent
				closeLabel={t("common:actions.close")}
				onOpenAutoFocus={(event) => {
					event.preventDefault();
					ideaRef.current?.focus();
				}}
				artwork={
					<div className="flex w-[min(520px,calc(100vw-64px))] flex-col rounded-[22px] bg-muted p-5 dark:bg-white/[0.05]">
						<textarea
							ref={ideaRef}
							aria-label={t("createPlugin.idea")}
							placeholder={t("createPlugin.placeholder")}
							value={idea}
							onChange={(event) => setIdea(event.target.value)}
							className={cn(
								TEXTAREA_FILL_CLASS,
								"h-28 resize-none bg-background px-3 py-2.5 text-[13px] leading-relaxed dark:bg-background/60",
							)}
						/>
						<Input
							aria-label={t("createPlugin.name")}
							placeholder={t("createPlugin.namePlaceholder")}
							maxLength={40}
							autoComplete="off"
							value={name}
							onChange={(event) => setName(event.target.value)}
							className={cn(INPUT_FILL_CLASS, "mt-2 h-9 bg-background px-3 text-[13px] md:text-[13px] dark:bg-background/60")}
						/>
						<p className="mt-5 px-3 text-[12px] text-muted-foreground">{t("createPlugin.examplesTitle")}</p>
						<ul className="mt-1.5 flex flex-col">
							{EXAMPLES.map(({ key, icon }) => (
								<li key={key}>
									<button
										type="button"
										onClick={() => {
											setIdea(t(`createPlugin.examples.${key}.idea`));
											setName(t(`createPlugin.examples.${key}.name`));
											ideaRef.current?.focus();
										}}
										className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring"
									>
										<span aria-hidden className={cn(icon, "h-4.5 w-4.5 shrink-0 text-muted-foreground")} />
										<span className="min-w-0">
											<span className="block text-[13px] text-foreground">{t(`createPlugin.examples.${key}.idea`)}</span>
											<span className="mt-0.5 block text-[11px] text-muted-foreground/70">
												{t(`createPlugin.examples.${key}.place`)}
											</span>
										</span>
									</button>
								</li>
							))}
						</ul>
					</div>
				}
			>
				<Dialog.Title className="text-[20px] font-semibold tracking-tight text-foreground">
					{t("createPlugin.title")}
				</Dialog.Title>
				<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
					{t("createPlugin.description")}
				</Dialog.Description>
				<Button variant="primary" className="mt-7 w-full" disabled={!idea.trim()} onClick={() => onStart({ idea, name })}>
					{t("createPlugin.start")}
				</Button>
				<Button
					variant="ghost"
					className="mt-2 w-full"
					onClick={() => void window.vetta.shell.openExternal(PLUGIN_DOCS_URL)}
				>
					{t("createPlugin.docs")}
				</Button>
				<p className="mt-6 text-[12px] leading-relaxed text-muted-foreground/70">{t("createPlugin.skillHint")}</p>
				<Button variant="link" size="xs" className="mt-1 self-start px-0" onClick={() => onCreateSkill(idea)}>
					{t("createPlugin.createSkill")}
				</Button>
			</StageDialogContent>
		</Dialog.Root>
	);
}
