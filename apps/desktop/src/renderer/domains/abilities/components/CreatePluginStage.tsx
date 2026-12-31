import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { Button, cn } from "@vetta-org/ui";
import { Dialog } from "radix-ui";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PluginRequest } from "../lib/plugin-creation-request";

/** 文档站按浏览器语言给中文或英文，地址不带语言前缀。 */
export const PLUGIN_DOCS_URL = "https://docs.openvetta.com/plugins/overview/";

/** 每个例子对应一个能放插件的位置；`area` 是它在缩略窗口里的 [x, y, 宽, 高]。 */
const EXAMPLES = [
	{ key: "page", area: [14, 3, 31, 26] },
	{ key: "panel", area: [32, 3, 13, 26] },
	{ key: "card", area: [18, 12, 18, 9] },
	{ key: "preview", area: [22, 3, 23, 26] },
] as const;

/** 缩略的 Vetta 窗口，点亮插件会出现的那一块。 */
function PlacementGlyph({ area: [x, y, width, height], active }: { area: (typeof EXAMPLES)[number]["area"]; active: boolean }): JSX.Element {
	return (
		<svg aria-hidden viewBox="0 0 48 32" className="mt-0.5 h-8 w-12 shrink-0">
			<rect width="48" height="32" rx="5" className="fill-foreground/[0.07]" />
			{[6, 10, 14].map((top) => (
				<rect key={top} x="4" y={top} width="6" height="1.5" rx="0.75" className="fill-foreground/20" />
			))}
			<rect
				x={x}
				y={y}
				width={width}
				height={height}
				rx="2.5"
				className={cn(
					"transition-colors duration-200",
					active ? "fill-primary" : "fill-foreground/20 group-hover:fill-primary group-focus-visible:fill-primary",
				)}
			/>
		</svg>
	);
}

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
	const nameId = useId();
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
					<div className="w-[min(600px,calc(100vw-64px))]">
						<Dialog.Title className="text-[13px] font-medium text-foreground">{t("createPlugin.title")}</Dialog.Title>
						<Dialog.Description className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
							{t("createPlugin.description")}
						</Dialog.Description>

						{/* 想法就是这一页的标题：直接写在舞台上，不套输入框。 */}
						<textarea
							ref={ideaRef}
							rows={2}
							aria-label={t("createPlugin.idea")}
							placeholder={t("createPlugin.placeholder")}
							value={idea}
							onChange={(event) => setIdea(event.target.value)}
							className="mt-10 block field-sizing-content max-h-[35vh] min-h-[2lh] w-full resize-none bg-transparent text-[28px] leading-[1.35] font-semibold tracking-tight text-foreground caret-primary outline-none placeholder:text-muted-foreground/35"
						/>
						<div className="mt-3 flex items-center gap-3">
							<label htmlFor={nameId} className="shrink-0 text-[13px] text-muted-foreground">
								{t("createPlugin.name")}
							</label>
							<input
								id={nameId}
								type="text"
								placeholder={t("createPlugin.namePlaceholder")}
								maxLength={40}
								autoComplete="off"
								value={name}
								onChange={(event) => setName(event.target.value)}
								className="h-8 min-w-0 flex-1 bg-transparent text-[13px] text-foreground caret-primary outline-none placeholder:text-muted-foreground/50"
							/>
							<Button variant="primary" disabled={!idea.trim()} onClick={() => onStart({ idea, name })}>
								{t("createPlugin.start")}
							</Button>
						</div>

						<p className="mt-14 text-[12px] text-muted-foreground/70">{t("createPlugin.examplesTitle")}</p>
						<ul className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 min-[640px]:grid-cols-2">
							{EXAMPLES.map(({ key, area }) => {
								const example = t(`createPlugin.examples.${key}.idea`);
								return (
									<li key={key}>
										<button
											type="button"
											onClick={() => {
												setIdea(example);
												setName(t(`createPlugin.examples.${key}.name`));
												ideaRef.current?.focus();
											}}
											className="group flex w-full items-start gap-3.5 text-left outline-none"
										>
											<PlacementGlyph area={area} active={idea === example} />
											<span className="min-w-0">
												<span
													className={cn(
														"block text-[13px] leading-snug transition-colors group-hover:text-foreground group-focus-visible:text-foreground",
														idea === example ? "text-foreground" : "text-foreground/75",
													)}
												>
													{example}
												</span>
												<span className="mt-1 block text-[11px] text-muted-foreground/70">
													{t(`createPlugin.examples.${key}.place`)}
												</span>
											</span>
										</button>
									</li>
								);
							})}
						</ul>

						<div className="mt-12 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] leading-relaxed text-muted-foreground/70">
							<p>{t("createPlugin.skillHint")}</p>
							<Button variant="link" size="xs" className="h-auto px-0" onClick={() => onCreateSkill(idea)}>
								{t("createPlugin.createSkill")}
							</Button>
							<Button
								variant="link"
								size="xs"
								className="ml-auto h-auto px-0 text-muted-foreground hover:text-foreground"
								onClick={() => void window.vetta.shell.openExternal(PLUGIN_DOCS_URL)}
							>
								{t("createPlugin.docs")}
							</Button>
						</div>
					</div>
				}
			/>
		</Dialog.Root>
	);
}
