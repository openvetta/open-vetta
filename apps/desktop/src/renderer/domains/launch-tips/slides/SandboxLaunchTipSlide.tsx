import { useTranslation } from "react-i18next";
import { LaunchTipCard } from "../components/LaunchTipSlideLayout";

/** 沙箱网络权限的示意：一条命令申请联网，只放行当前这一条。 */
function NetworkPermissionMock({ className }: { readonly className?: string }): JSX.Element {
	const { t } = useTranslation("common");
	return (
		<div className={`rounded-xl border border-border/50 bg-background/40 p-4 ${className ?? ""}`}>
			<div className="flex items-center gap-2">
				<span aria-hidden className="icon-[solar--terminal-square-linear] h-4 w-4 shrink-0 text-muted-foreground" />
				<code className="min-w-0 flex-1 truncate font-mono text-[12px] text-foreground">
					curl https://api.example.com
				</code>
				<span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-500">
					{t("launchTips.sandbox.mock.networkRequest")}
				</span>
			</div>
			<div className="mt-3 flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-3">
				<span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15">
					<span aria-hidden className="icon-[solar--shield-keyhole-linear] h-4 w-4 text-primary" />
				</span>
				<div className="min-w-0 flex-1">
					<div className="text-[12px] font-medium text-foreground">
						{t("launchTips.sandbox.mock.promptTitle")}
					</div>
					<p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
						{t("launchTips.sandbox.mock.promptDescription")}
					</p>
				</div>
			</div>
			<div className="mt-3 flex items-center gap-2">
				<span className="rounded-full bg-primary px-3 py-1 text-[11px] font-medium text-primary-foreground">
					{t("launchTips.sandbox.mock.allowOnce")}
				</span>
				<span className="rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-foreground">
					{t("launchTips.sandbox.mock.deny")}
				</span>
				<span className="ml-auto text-[11px] text-muted-foreground">{t("launchTips.sandbox.mock.hint")}</span>
			</div>
		</div>
	);
}

export function SandboxLaunchTipSlide(): JSX.Element {
	const { t } = useTranslation("common");
	return (
		<LaunchTipCard>
			<div className="flex items-start gap-4">
				<div className="flex size-12 shrink-0 items-center justify-center rounded-2xl border border-border/50 bg-card/40">
					<span aria-hidden className="icon-[solar--shield-keyhole-linear] h-6 w-6 text-primary" />
				</div>
				<div className="min-w-0 flex-1">
					<p className="text-[11px] font-semibold tracking-[0.08em] text-primary uppercase">
						{t("launchTips.sandbox.eyebrow")}
					</p>
					<h3 className="mt-1.5 text-[19px] leading-snug font-semibold tracking-tight text-foreground">
						{t("launchTips.sandbox.title")}
					</h3>
				</div>
			</div>
			<p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
				{t("launchTips.sandbox.description")}
			</p>
			<NetworkPermissionMock className="mt-5" />
		</LaunchTipCard>
	);
}
