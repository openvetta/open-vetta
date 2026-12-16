// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SshHostDialog } from "./SshHostDialog";
import type { SshHostFormState, SshHostsSettingsLabels, SshHostsSettingsModel } from "./useSshHostsSettingsModel";

afterEach(cleanup);

const labels: SshHostsSettingsLabels = {
	title: "sshHosts",
	description: "",
	loading: "",
	section: "",
	add: "add",
	addTitle: "addTitle",
	editTitle: "editTitle",
	save: "save",
	cancel: "cancel",
	empty: "",
	emptyHint: "",
	importFromConfig: "",
	importNone: "",
	importDone: "",
	fieldLabel: "fieldLabel",
	fieldLabelHint: "",
	kindSsh: "kindSsh",
	kindWsl: "kindWsl",
	fieldDistro: "fieldDistro",
	fieldDistroHint: "",
	wsl: { label: "", hint: "", placeholder: "", none: "", refresh: "", showInternal: "" },
	fieldHost: "fieldHost",
	fieldHostHint: "",
	fieldUsername: "fieldUsername",
	fieldUsernameHint: "",
	passwordIgnoresConfigKey: "",
	fieldPort: "fieldPort",
	fieldIdentityFile: "fieldIdentityFile",
	fieldIdentityFileHint: "fieldIdentityFileHint",
	identityFilePick: "identityFilePick",
	identityFileDialogTitle: "",
	identityFileFilterPrivateKey: "",
	identityFileFilterAll: "",
	authKey: "authKey",
	authPassword: "authPassword",
	fieldPassword: "fieldPassword",
	fieldPasswordHint: "",
	fieldPasswordSavedHint: "",
	test: "",
	testing: "",
	testDetails: "",
	edit: "",
	remove: "",
	removeTitle: "",
	removeConfirm: "",
	statusConnected: "",
	statusUnverifiable: "",
	statusUnknown: "",
};

const form: SshHostFormState = {
	kind: "ssh",
	distro: "",
	label: "",
	host: "build-01",
	username: "",
	port: "",
	identityFile: "~/keys/my key",
	authMethod: "key",
	password: "",
};

function createModel(overrides: Partial<SshHostsSettingsModel> = {}): SshHostsSettingsModel {
	return {
		loading: false,
		hosts: [],
		editingId: "new",
		form,
		saving: false,
		formError: null,
		identityFileFeedback: null,
		identityFilePicking: false,
		testingId: null,
		rowMessage: {},
		importing: false,
		wslDistros: [],
		wslDistrosLoading: false,
		labels,
		actions: {
			startAdd: vi.fn(),
			startEdit: vi.fn(),
			cancelEdit: vi.fn(),
			setForm: vi.fn(),
			submit: vi.fn(async () => {}),
			pickIdentityFile: vi.fn(async () => {}),
			inspectIdentityFile: vi.fn(async () => {}),
			test: vi.fn(async () => {}),
			remove: vi.fn(),
			importFromConfig: vi.fn(async () => {}),
			refreshWslDistros: vi.fn(async () => {}),
		},
		...overrides,
	};
}

describe("SshHostDialog 私钥字段", () => {
	it("私钥输入框保留手动输入，点击选择文件按钮触发选择，失焦触发检查", () => {
		const patches: Array<Partial<SshHostFormState>> = [];
		let inspectCount = 0;
		let pickCount = 0;
		const model = createModel();
		model.actions.setForm = (patch) => {
			patches.push(patch);
		};
		model.actions.inspectIdentityFile = async () => {
			inspectCount += 1;
		};
		model.actions.pickIdentityFile = async () => {
			pickCount += 1;
		};
		render(<SshHostDialog model={model} />);

		const input = screen.getByLabelText("fieldIdentityFile") as HTMLInputElement;
		expect(input.value).toBe("~/keys/my key");

		fireEvent.change(input, { target: { value: "~/.ssh/id_ed25519" } });
		expect(patches).toEqual([{ identityFile: "~/.ssh/id_ed25519" }]);

		fireEvent.blur(input);
		expect(inspectCount).toBe(1);

		fireEvent.click(screen.getByRole("button", { name: /identityFilePick/ }));
		expect(pickCount).toBe(1);
	});

	it("选择框打开期间禁用选择按钮", () => {
		render(<SshHostDialog model={createModel({ identityFilePicking: true })} />);
		const button = screen.getByRole("button", { name: /identityFilePick/ }) as HTMLButtonElement;
		expect(button.disabled).toBe(true);
	});

	it("检查反馈按状态显示：错误可被读屏捕获，警告与成功用普通文本", () => {
		const model = createModel();
		const { rerender } = render(<SshHostDialog model={model} />);
		expect(screen.queryByRole("alert")).toBeNull();

		rerender(
			<SshHostDialog
				model={createModel({
					identityFileFeedback: { tone: "error", text: "sshIdentityFileErrorUnreadable" },
				})}
			/>,
		);
		expect(screen.getByRole("alert").textContent).toBe("sshIdentityFileErrorUnreadable");

		rerender(
			<SshHostDialog
				model={createModel({
					identityFileFeedback: { tone: "warning", text: "sshIdentityFileWarningPermissions" },
				})}
			/>,
		);
		expect(screen.queryByRole("alert")).toBeNull();
		expect(screen.getByText("sshIdentityFileWarningPermissions")).toBeTruthy();
	});
});
