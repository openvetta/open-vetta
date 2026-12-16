import { MotionSelect } from "@vetta-org/theme-ui/settings";
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle } from "@vetta-org/ui";
import { SegmentedControl } from "@vetta-org/theme-ui/shared";
import { useId, useState } from "react";
import { InputField } from "./SettingsFormFields";
import { composeTarget, splitTarget, type SshHostsSettingsModel } from "./useSshHostsSettingsModel";

/**
 * 新增/编辑主机的对话框。
 *
 * 字段只留这些。ProxyJump、跳板、IdentityAgent 这些一律交给 `~/.ssh/config`——
 * OpenSSH 会在连接时自己解析，在这里再抄一份只会与用户后续的修改漂移。
 *
 * 认证方式用 Tab 切换：私钥（含 ssh-agent 与默认身份）或密码。密码只在提交时传给主进程
 * 进加密凭据库，编辑时不回显；留空表示沿用已保存的口令。
 */
export function SshHostDialog({ model }: { model: SshHostsSettingsModel }): JSX.Element {
	const { labels, form, actions } = model;
	const open = model.editingId !== null;
	const editing = model.editingId !== null && model.editingId !== "new";
	const editedHost = editing ? model.hosts.find((host) => host.id === model.editingId) : undefined;
	const passwordSaved = editedHost?.authMethod === "password";
	const identityFileFeedback = model.identityFileFeedback;
	// aria-describedby 必须指向真实存在的元素；用 useId 避免同页多个表单撞 id。
	const identityFileFeedbackId = useId();
	// 标签与输入框显式绑定：点「私钥文件」也要聚焦到输入框，和原来的 <label> 一致。
	const identityFileInputId = useId();
	const usingPassword = form.authMethod === "password";
	const isWsl = form.kind === "wsl";
	// 容器运行时自建的发行版默认藏起来：用户要选的是写代码的那台 Linux。
	const [showInternal, setShowInternal] = useState(false);
	const visibleDistros = showInternal ? model.wslDistros : model.wslDistros.filter((distro) => !distro.internal);
	// WSL 发行版只需要一个名字；SSH 主机才需要地址。
	const canSubmit = (isWsl ? form.distro.trim().length > 0 : form.host.trim().length > 0) && !model.saving;

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next) actions.cancelEdit();
			}}
		>
			<DialogContent className="max-h-[min(90vh,720px)] overflow-y-auto sm:max-w-[480px]">
				<DialogHeader className="pr-6 text-left">
					<DialogTitle className="text-base font-semibold tracking-tight text-foreground">
						{editing ? labels.editTitle : labels.addTitle}
					</DialogTitle>
				</DialogHeader>
				<form
					className="flex flex-col gap-3"
					onSubmit={(event) => {
						event.preventDefault();
						if (canSubmit) void actions.submit();
					}}
				>
					{/* 种类只在新建时可选：把一台已登记的主机在 ssh 与 WSL 之间改来改去，
					    等于让所有指向它的项目悄悄换一台机器执行。 */}
					{!editing && (
						<SegmentedControl
							className="self-start"
							items={[
								{ key: "ssh", label: labels.kindSsh },
								{ key: "wsl", label: labels.kindWsl },
							]}
							value={form.kind}
							onChange={(kind) => actions.setForm({ kind: kind === "wsl" ? "wsl" : "ssh" })}
						/>
					)}

					{isWsl ? (
						<>
							<Field label={labels.fieldDistro} hint={labels.wsl.hint}>
								<div className="flex items-center gap-2">
									<MotionSelect
										value={form.distro}
										placeholder={labels.wsl.placeholder}
										aria-label={labels.fieldDistro}
										triggerClassName="min-w-0 max-w-[260px]"
										options={[
											...visibleDistros.map((distro) => ({ value: distro.name, label: distro.name })),
											// 已保存的发行版可能已卸载：仍要显示出来，否则编辑时值会凭空消失。
											...(form.distro && !visibleDistros.some((distro) => distro.name === form.distro)
												? [{ value: form.distro, label: form.distro }]
												: []),
										]}
										onValueChange={(distro) => actions.setForm({ distro })}
									/>
									<Button
										type="button"
										variant="ghost"
										size="sm"
										disabled={model.wslDistrosLoading}
										onClick={() => void actions.refreshWslDistros()}
									>
										<span
											className={`icon-[mdi--refresh] h-3.5 w-3.5 ${model.wslDistrosLoading ? "animate-spin" : ""}`}
										/>
										{labels.wsl.refresh}
									</Button>
								</div>
							</Field>
							{model.wslDistros.length === 0 && !model.wslDistrosLoading && (
								<p className="text-[11px] text-muted-foreground">{labels.wsl.none}</p>
							)}
							{model.wslDistros.some((distro) => distro.internal) && (
								<label className="flex items-center gap-2 text-[11px] text-muted-foreground">
									<input
										type="checkbox"
										checked={showInternal}
										onChange={(event) => setShowInternal(event.target.checked)}
									/>
									{labels.wsl.showInternal}
								</label>
							)}
							<Field label={labels.fieldLabel} hint={labels.fieldLabelHint}>
								<InputField
									value={form.label}
									onChange={(value) => actions.setForm({ label: value })}
									placeholder={form.distro || "Ubuntu"}
									aria-label={labels.fieldLabel}
								/>
							</Field>
						</>
					) : (
						<>
							<div className="flex gap-3">
								<div className="min-w-0 flex-1">
									<Field label={labels.fieldHost} hint={labels.fieldHostHint}>
										<InputField
											value={form.host}
											onChange={(value) => {
												// 直接粘贴 user@host 时自动拆到用户名里，省得用户再手动挪。
												const pasted = value.includes("@") && form.username === "";
												actions.setForm(pasted ? splitTarget(value) : { host: value });
											}}
											placeholder="192.168.1.10"
											aria-label={labels.fieldHost}
											autoFocus
										/>
									</Field>
								</div>
								<div className="w-24 shrink-0">
									<Field label={labels.fieldPort}>
										<InputField
											value={form.port}
											onChange={(value) => actions.setForm({ port: value.replace(/\D/g, "") })}
											placeholder="22"
											aria-label={labels.fieldPort}
										/>
									</Field>
								</div>
							</div>

							<Field label={labels.fieldUsername} hint={labels.fieldUsernameHint}>
								<InputField
									value={form.username}
									onChange={(value) => actions.setForm({ username: value })}
									placeholder="root"
									aria-label={labels.fieldUsername}
								/>
							</Field>

							<SegmentedControl
								className="self-start"
								items={[
									{ key: "key", label: labels.authKey },
									{ key: "password", label: labels.authPassword },
								]}
								value={form.authMethod}
								onChange={(authMethod) => actions.setForm({ authMethod })}
							/>

							{usingPassword ? (
								<Field
									label={labels.fieldPassword}
									hint={`${passwordSaved ? labels.fieldPasswordSavedHint : labels.fieldPasswordHint} ${labels.passwordIgnoresConfigKey}`}
								>
									<InputField
										type="password"
										value={form.password}
										onChange={(value) => actions.setForm({ password: value })}
										placeholder={passwordSaved ? "••••••••" : undefined}
										aria-label={labels.fieldPassword}
									/>
								</Field>
							) : (
								<div className="flex flex-col gap-1.5">
									<label htmlFor={identityFileInputId} className="text-[12px] font-medium text-foreground">
										{labels.fieldIdentityFile}
									</label>
									<div className="flex items-center gap-2">
										<div className="min-w-0 flex-1">
											<InputField
												id={identityFileInputId}
												value={form.identityFile}
												onChange={(value) => actions.setForm({ identityFile: value })}
												onBlur={() => void actions.inspectIdentityFile()}
												placeholder="~/.ssh/id_ed25519"
												aria-label={labels.fieldIdentityFile}
												aria-invalid={identityFileFeedback?.tone === "error" ? true : undefined}
												aria-describedby={identityFileFeedback ? identityFileFeedbackId : undefined}
												aria-errormessage={identityFileFeedback?.tone === "error" ? identityFileFeedbackId : undefined}
											/>
										</div>
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={model.identityFilePicking}
											onClick={() => void actions.pickIdentityFile()}
										>
											<span className="icon-[solar--folder-open-linear] h-3.5 w-3.5" aria-hidden="true" />
											{labels.identityFilePick}
										</Button>
									</div>
									<span className="text-[11px] text-muted-foreground">{labels.fieldIdentityFileHint}</span>
									{/*
									 * 例行检查结果（检查中、权限警告、成功）放进常驻的 polite live region：
									 * 屏幕阅读器在异步检查结束时才会读到变化，错误则用 alert 立即打断。
									 */}
									{identityFileFeedback?.tone === "error" ? (
										<span id={identityFileFeedbackId} role="alert" className="text-[11px] text-destructive">
											{identityFileFeedback.text}
										</span>
									) : (
										<span
											id={identityFileFeedbackId}
											role="status"
											className={
												identityFileFeedback?.tone === "warning"
													? "text-[11px] text-amber-400"
													: "text-[11px] text-muted-foreground"
											}
										>
											{identityFileFeedback?.text}
										</span>
									)}
								</div>
							)}

							<Field label={labels.fieldLabel} hint={labels.fieldLabelHint}>
								<InputField
									value={form.label}
									onChange={(value) => actions.setForm({ label: value })}
									placeholder={composeTarget(form.username, form.host)}
									aria-label={labels.fieldLabel}
								/>
							</Field>
						</>
					)}

					{model.formError !== null && (
						<p role="alert" className="text-[12px] text-destructive">
							{model.formError}
						</p>
					)}

					<div className="flex items-center justify-end gap-2 pt-1">
						<Button type="button" variant="ghost" size="sm" onClick={actions.cancelEdit}>
							{labels.cancel}
						</Button>
						<Button type="submit" variant="primary" size="sm" disabled={!canSubmit}>
							{labels.save}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}

/** 可见 label + 可选说明。占位符不能替代 label——一开始输入它就消失了。 */
function Field({
	label,
	hint,
	children,
}: {
	label: string;
	hint?: string;
	children: React.ReactNode;
}): JSX.Element {
	return (
		<label className="flex flex-col gap-1.5">
			<span className="text-[12px] font-medium text-foreground">{label}</span>
			{children}
			{hint !== undefined && <span className="text-[11px] text-muted-foreground">{hint}</span>}
		</label>
	);
}

