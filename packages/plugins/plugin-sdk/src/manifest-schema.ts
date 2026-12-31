import { Type, type Static } from "@sinclair/typebox";
import { SkillSurfaceVisibilitySchema, SkillVisibilitySchema } from "@vetta-org/capability-sdk";
import { PLUGIN_PERMISSIONS } from "./permissions.js";

const NON_WHITESPACE_PATTERN = "\\S";

export const PluginIdSchema = Type.String({
	minLength: 1,
	maxLength: 64,
	pattern: "^[a-z0-9][a-z0-9._-]{0,63}$",
	description: "Stable lowercase plugin identifier.",
});

export const PluginVersionSchema = Type.String({
	minLength: 1,
	maxLength: 64,
	pattern: "^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$",
	description: "Plugin version without path separators.",
});

export const PluginCommandNameSchema = Type.String({
	minLength: 1,
	maxLength: 64,
	pattern: "^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$",
	description: "Bare executable name declared by the plugin.",
});

export const PluginCommandNamesSchema = Type.Array(PluginCommandNameSchema);

const PluginCliCommandSchema = Type.Object(
	{
		command: PluginCommandNameSchema,
		args: Type.Optional(Type.Array(Type.String(), { maxItems: 64 })),
		timeoutMs: Type.Optional(Type.Number({ minimum: 1_000, maximum: 30 * 60_000 })),
	},
	{ additionalProperties: false },
);

export const PluginCliProviderManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		command: PluginCommandNameSchema,
		/**
		 * Only probe for the CLI and leave installing to `ctx.cliProviders.install()`. A missing optional CLI
		 * does not hold back the plugin's Agent contributions. Requires Plugin API `^2.23.0`.
		 */
		optional: Type.Optional(Type.Boolean()),
		probe: Type.Optional(
			Type.Object(
				{
					args: Type.Optional(Type.Array(Type.String(), { maxItems: 64 })),
					timeoutMs: Type.Optional(Type.Number({ minimum: 1_000, maximum: 120_000 })),
				},
				{ additionalProperties: false },
			),
		),
		install: PluginCliCommandSchema,
	},
	{ additionalProperties: false },
);

const PluginServiceArchiveSchema = Type.Union([
	Type.Literal("file"),
	Type.Literal("zip"),
	Type.Literal("tar.gz"),
]);

export const PluginServiceArtifactSchema = Type.Object(
	{
		sha256: Type.String({ pattern: "^[a-f0-9]{64}$" }),
		archive: PluginServiceArchiveSchema,
		/** Relative file (archive=file) or directory (archive=zip/tar.gz) below the managed runtime root. */
		destination: Type.String({ minLength: 1, maxLength: 512 }),
	},
	{ additionalProperties: false },
);

export const PluginServicePlatformSchema = Type.Object(
	{
		executable: Type.String({ minLength: 1, maxLength: 512 }),
		artifacts: Type.Array(PluginServiceArtifactSchema, { minItems: 1, maxItems: 8 }),
	},
	{ additionalProperties: false },
);

export const PluginServiceProviderManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		runtime: Type.Object(
			{
				/** `managed-binary` is the backwards-compatible default. */
				kind: Type.Optional(Type.Union([Type.Literal("managed-binary"), Type.Literal("host-node")])),
				version: PluginVersionSchema,
				/** Entry script relative to the installed runtime (required for host-node). */
				entry: Type.Optional(Type.String({ minLength: 1, maxLength: 512 })),
				platforms: Type.Record(
					Type.String({ pattern: "^(win32|darwin|linux)-(x64|arm64)$" }),
					PluginServicePlatformSchema,
				),
			},
			{ additionalProperties: false },
		),
		credentials: Type.Optional(
			Type.Array(
				Type.Object(
					{
						id: PluginIdSchema,
						bytes: Type.Optional(Type.Integer({ minimum: 16, maximum: 64 })),
					},
					{ additionalProperties: false },
				),
				{ minItems: 1, maxItems: 8 },
			),
		),
		templates: Type.Optional(
			Type.Array(
				Type.Object(
					{
						source: Type.String({ minLength: 1, maxLength: 512 }),
						destination: Type.String({ minLength: 1, maxLength: 512 }),
						/** create preserves a data file; render regenerates a cache file on every start. */
						mode: Type.Union([Type.Literal("create"), Type.Literal("render")]),
					},
					{ additionalProperties: false },
				),
				{ minItems: 1, maxItems: 16 },
			),
		),
		process: Type.Object(
			{
				args: Type.Optional(Type.Array(Type.String(), { maxItems: 64 })),
				env: Type.Optional(Type.Record(Type.String({ minLength: 1 }), Type.String())),
			},
			{ additionalProperties: false },
		),
		health: Type.Object(
			{
				path: Type.String({ minLength: 1, maxLength: 1_024, pattern: "^/[^/]*" }),
				credentialId: Type.Optional(PluginIdSchema),
				timeoutMs: Type.Optional(Type.Integer({ minimum: 1_000, maximum: 120_000 })),
				readiness: Type.Optional(
					Type.Object({ mode: Type.Literal("plugin") }, { additionalProperties: false }),
				),
			},
			{ additionalProperties: false },
		),
	},
	{ additionalProperties: false },
);

const HttpsUrlSchema = Type.String({ minLength: 9, maxLength: 2_048, pattern: "^https://[^\\s]+$" });

/** OAuth 2.0 authorization code flow with PKCE, run by the host. See `ctx.connections`. */
export const PluginOAuthProviderManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		/** Shown to the user. `%key%` uses the plugin's own catalog. */
		label: Type.String({ minLength: 1, maxLength: 80, pattern: NON_WHITESPACE_PATTERN }),
		authorizationUrl: HttpsUrlSchema,
		tokenUrl: HttpsUrlSchema,
		revocationUrl: Type.Optional(HttpsUrlSchema),
		/** Read once after authorizing, only to show which account is connected. */
		userInfoUrl: Type.Optional(HttpsUrlSchema),
		/** Field of the user info or id token with the account name. Common names are tried by default. */
		accountField: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
		scopes: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 256 }), { maxItems: 64 })),
		/** Public client id. Leave out when every user brings their own client. Never ship a client secret. */
		clientId: Type.Optional(Type.String({ minLength: 1, maxLength: 512, pattern: NON_WHITESPACE_PATTERN })),
		/** How the token endpoint expects the client. Defaults to `post` with a secret and `none` without. */
		clientAuth: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("basic"), Type.Literal("post")])),
		/** Extra query parameters of the authorization page, such as `access_type=offline`. */
		extraParams: Type.Optional(Type.Record(Type.String(), Type.String({ maxLength: 512 }))),
		/** Only when the service insists on an exact redirect address: `http://127.0.0.1:<port>/callback`. */
		redirectPort: Type.Optional(Type.Integer({ minimum: 1_024, maximum: 65_535 })),
		redirectHost: Type.Optional(Type.Union([Type.Literal("127.0.0.1"), Type.Literal("localhost")])),
	},
	{ additionalProperties: false },
);

export const PluginProvidersManifestSchema = Type.Object(
	{
		cli: Type.Optional(Type.Array(PluginCliProviderManifestSchema, { minItems: 1, maxItems: 16 })),
		services: Type.Optional(Type.Array(PluginServiceProviderManifestSchema, { minItems: 1, maxItems: 8 })),
		oauth: Type.Optional(Type.Array(PluginOAuthProviderManifestSchema, { minItems: 1, maxItems: 16 })),
	},
	{ additionalProperties: false },
);

export const PluginNetworkManifestSchema = Type.Object(
	{
		allowedHosts: Type.Array(Type.String({ minLength: 1, maxLength: 253, pattern: NON_WHITESPACE_PATTERN }), {
			minItems: 1,
			maxItems: 128,
		}),
	},
	{ additionalProperties: true },
);

export const PluginBrowserManifestSchema = Type.Object(
	{
		allowedHosts: Type.Array(Type.String({ minLength: 1, maxLength: 253, pattern: NON_WHITESPACE_PATTERN }), {
			minItems: 1,
			maxItems: 128,
		}),
	},
	{ additionalProperties: true },
);

export const PluginPermissionSchema = Type.Union(
	PLUGIN_PERMISSIONS.map((permission) => Type.Literal(permission)),
	{ description: "Host capability requested by the plugin." },
);

const NonWhitespaceStringSchema = Type.String({ pattern: NON_WHITESPACE_PATTERN });
const OptionalAgentModesSchema = Type.Optional(
	Type.Union([NonWhitespaceStringSchema, Type.Array(NonWhitespaceStringSchema)]),
);
const StringRecordSchema = Type.Record(Type.String(), Type.String());

const PluginMcpCommonProperties = {
	disabled: Type.Optional(Type.Boolean()),
	autoApprove: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
	startupTimeout: Type.Optional(Type.Number()),
	debug: Type.Optional(Type.Boolean()),
	displayName: Type.Optional(Type.String()),
	description: Type.Optional(Type.String()),
	agent_mode: OptionalAgentModesSchema,
};

export const PluginMcpStdioServerConfigSchema = Type.Object(
	{
		...PluginMcpCommonProperties,
		type: Type.Optional(Type.Literal("stdio")),
		command: NonWhitespaceStringSchema,
		args: Type.Optional(Type.Array(Type.String())),
		env: Type.Optional(StringRecordSchema),
		cwd: Type.Optional(Type.String()),
	},
	{ additionalProperties: true },
);

export const PluginMcpHttpServerConfigSchema = Type.Object(
	{
		...PluginMcpCommonProperties,
		type: Type.Literal("http"),
		url: NonWhitespaceStringSchema,
		headers: Type.Optional(StringRecordSchema),
		oauthClientId: Type.Optional(Type.String()),
		oauthDeviceFlow: Type.Optional(Type.Boolean()),
		oauthScopes: Type.Optional(Type.String()),
	},
	{ additionalProperties: true },
);

/** HTTP MCP served by one of this plugin's managed local services. */
export const PluginMcpServiceServerConfigSchema = Type.Object(
	{
		...PluginMcpCommonProperties,
		type: Type.Literal("service"),
		serviceId: PluginIdSchema,
		path: Type.String({ pattern: "^/[^/]*" }),
	},
	{ additionalProperties: true },
);

export const PluginMcpServerConfigSchema = Type.Union([
	PluginMcpStdioServerConfigSchema,
	PluginMcpHttpServerConfigSchema,
	PluginMcpServiceServerConfigSchema,
]);

const PluginMcpServerMapSchema = Type.Record(
	Type.String({ pattern: NON_WHITESPACE_PATTERN }),
	PluginMcpServerConfigSchema,
	{ additionalProperties: false },
);

export const PluginSkillPresentationRuleSchema = Type.Object(
	{
		defaultVisibility: Type.Optional(SkillVisibilitySchema),
		surfaces: Type.Optional(SkillSurfaceVisibilitySchema),
		displayName: Type.Optional(NonWhitespaceStringSchema),
		displayDescription: Type.Optional(NonWhitespaceStringSchema),
	},
	{ additionalProperties: false },
);
export const PluginSkillPresentationSchema = Type.Object(
	{
		defaultVisibility: Type.Optional(SkillVisibilitySchema),
		surfaces: Type.Optional(SkillSurfaceVisibilitySchema),
		skills: Type.Optional(Type.Record(NonWhitespaceStringSchema, PluginSkillPresentationRuleSchema)),
	},
	{ additionalProperties: false },
);

export const PluginAgentManifestSchema = Type.Object(
	{
		systemPrompt: Type.Optional(
			Type.Object(
				{
					promptPaths: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
				},
				{ additionalProperties: true },
			),
		),
		skillPaths: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
		skillPresentation: Type.Optional(PluginSkillPresentationSchema),
		mcpServers: Type.Optional(Type.Union([NonWhitespaceStringSchema, PluginMcpServerMapSchema])),
		toolPolicy: Type.Optional(
			Type.Object(
				{
					allow: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
					deny: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
				},
				{ additionalProperties: true },
			),
		),
	},
	{ additionalProperties: true },
);

export const PluginModuleFederationManifestSchema = Type.Object(
	{
		remoteName: Type.String({ pattern: "^[A-Za-z_$][A-Za-z0-9_$-]{0,63}$" }),
		expose: Type.String({ pattern: "^\\./(?!.*\\.\\.)(?!.*\\\\).+$" }),
	},
	{ additionalProperties: true },
);

/** Host presets a theme can name instead of spelling out bubble colors. */
export const PLUGIN_THEME_BUBBLE_PRESETS = ["blue", "yellow", "green", "purple", "pink"] as const;

const PluginThemeBubbleHexSchema = Type.String({ pattern: "^#[0-9a-fA-F]{6}$" });

/** Color of the user's chat bubbles: a host preset, or a background with an optional text color. */
export const PluginThemeBubbleSchema = Type.Union([
	Type.Union(PLUGIN_THEME_BUBBLE_PRESETS.map((preset) => Type.Literal(preset))),
	Type.Object(
		{
			background: PluginThemeBubbleHexSchema,
			/** The host picks a readable text color when omitted. */
			foreground: Type.Optional(PluginThemeBubbleHexSchema),
		},
		{ additionalProperties: false },
	),
]);

/**
 * Appearance that belongs with a theme. Backgrounds, ornament and app icon are ids declared by the same plugin.
 * Selecting the theme applies them; a slot that is left out keeps the user's choice.
 */
export const PluginThemePairingSchema = Type.Object(
	{
		/** Background of the new-session page. */
		newSession: Type.Optional(PluginIdSchema),
		/** Background of the chat page. */
		chat: Type.Optional(PluginIdSchema),
		ornament: Type.Optional(PluginIdSchema),
		/** Needs Plugin API `^2.25.0`. */
		bubble: Type.Optional(PluginThemeBubbleSchema),
		/** Needs Plugin API `^2.25.0`. */
		appIcon: Type.Optional(PluginIdSchema),
	},
	{ additionalProperties: false, minProperties: 1 },
);

/** A color theme shipped by the plugin; the colors live in the referenced JSON file (see `theme.ts`). */
export const PluginThemeManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		label: NonWhitespaceStringSchema,
		path: NonWhitespaceStringSchema,
		/** Needs Plugin API `^2.22.0`. */
		pairing: Type.Optional(PluginThemePairingSchema),
	},
	{ additionalProperties: false },
);

/**
 * Packaged image. The charset keeps the path usable verbatim inside a URL, and the
 * extensions are the still formats the host serves with a proper content type.
 */
const PluginPackagedImagePathSchema = Type.String({
	maxLength: 256,
	pattern: "^[A-Za-z0-9._/-]+\\.(?:webp|png|jpg|jpeg|svg)$",
	description: "Path of a packaged .webp, .png, .jpg, .jpeg or .svg file.",
});

/** One image for both modes, or one per mode. */
export const PluginAppearanceImageSchema = Type.Union([
	PluginPackagedImagePathSchema,
	Type.Object(
		{ light: PluginPackagedImagePathSchema, dark: PluginPackagedImagePathSchema },
		{ additionalProperties: false },
	),
]);

export const PluginBackgroundSurfaceSchema = Type.Union([Type.Literal("new-session"), Type.Literal("chat")]);

/** A still image behind a page: `cover` fills it like a wallpaper, `tile` repeats it as a texture. */
export const PluginBackgroundManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		label: NonWhitespaceStringSchema,
		image: PluginAppearanceImageSchema,
		fit: Type.Union([Type.Literal("cover"), Type.Literal("tile")]),
		/** Edge length of one tile in CSS pixels; the image's own size when omitted. */
		tileSize: Type.Optional(Type.Integer({ minimum: 8, maximum: 1024 })),
		opacity: Type.Optional(Type.Number({ minimum: 0.05, maximum: 1 })),
		/** Pages that offer this background; both when omitted. */
		surfaces: Type.Optional(Type.Array(PluginBackgroundSurfaceSchema, { minItems: 1, uniqueItems: true })),
	},
	{ additionalProperties: false },
);

/** A still image sitting on the top edge of the new-session composer. */
export const PluginOrnamentManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		label: NonWhitespaceStringSchema,
		image: PluginAppearanceImageSchema,
		/** Rendered width in CSS pixels. */
		width: Type.Optional(Type.Integer({ minimum: 32, maximum: 240 })),
		/** How far the image hangs below the composer's top edge, in CSS pixels. */
		overlap: Type.Optional(Type.Integer({ minimum: 0, maximum: 48 })),
	},
	{ additionalProperties: false },
);

/**
 * An application icon the user can pick for the Dock, taskbar and windows. The image is a square that fills
 * the whole canvas; the host cuts the platform's icon shape. PNG only, because the operating system draws it.
 */
export const PluginAppIconManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		label: NonWhitespaceStringSchema,
		image: Type.String({
			maxLength: 256,
			pattern: "^[A-Za-z0-9._/-]+\\.png$",
			description: "Path of a packaged square .png file, 512 to 2048 pixels wide.",
		}),
	},
	{ additionalProperties: false },
);

export const PluginManifestSchema = Type.Object(
	{
		id: PluginIdSchema,
		name: NonWhitespaceStringSchema,
		version: PluginVersionSchema,
		pluginApiVersion: NonWhitespaceStringSchema,
		/** Omitted together with `moduleFederation` by plugins that only ship `themes`, `backgrounds`, `ornaments` or `appIcons`. */
		entry: Type.Optional(NonWhitespaceStringSchema),
		moduleFederation: Type.Optional(PluginModuleFederationManifestSchema),
		themes: Type.Optional(Type.Array(PluginThemeManifestSchema, { maxItems: 64 })),
		backgrounds: Type.Optional(Type.Array(PluginBackgroundManifestSchema, { maxItems: 64 })),
		ornaments: Type.Optional(Type.Array(PluginOrnamentManifestSchema, { maxItems: 64 })),
		/** Needs Plugin API `^2.25.0`. */
		appIcons: Type.Optional(Type.Array(PluginAppIconManifestSchema, { maxItems: 64 })),
		agent: Type.Optional(PluginAgentManifestSchema),
		providers: Type.Optional(PluginProvidersManifestSchema),
		styles: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
		permissions: Type.Optional(Type.Array(PluginPermissionSchema)),
		network: Type.Optional(PluginNetworkManifestSchema),
		browser: Type.Optional(PluginBrowserManifestSchema),
		commands: Type.Optional(PluginCommandNamesSchema),
		description: Type.Optional(Type.String()),
		author: Type.Optional(Type.String()),
		/** Names come from the community index (`plugins/categories.json` there), which ignores the ones it does not have. */
		categories: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
		icon: Type.Optional(NonWhitespaceStringSchema),
		guidingWords: Type.Optional(Type.Array(NonWhitespaceStringSchema)),
		defaultLocale: Type.Optional(
			Type.String({ minLength: 2, maxLength: 16, pattern: "^[a-zA-Z][a-zA-Z0-9-]{1,15}$" }),
		),
		contributionMode: Type.Optional(
			Type.Object(
				{
					hardIsolation: Type.Optional(Type.Boolean()),
				},
				{ additionalProperties: true },
			),
		),
		agent_mode: OptionalAgentModesSchema,
	},
	{
		$id: "PluginManifest",
		additionalProperties: true,
		description: "Vetta desktop plugin manifest (plugin.json).",
	},
);

export type PluginMcpServerConfig = Static<typeof PluginMcpServerConfigSchema>;
export type PluginAgentManifest = Static<typeof PluginAgentManifestSchema>;
export type PluginSkillPresentation = Static<typeof PluginSkillPresentationSchema>;
export type PluginSkillPresentationRule = Static<typeof PluginSkillPresentationRuleSchema>;
export type PluginCliProviderManifest = Static<typeof PluginCliProviderManifestSchema>;
export type PluginOAuthProviderManifest = Static<typeof PluginOAuthProviderManifestSchema>;
export type PluginServiceArtifact = Static<typeof PluginServiceArtifactSchema>;
export type PluginServicePlatform = Static<typeof PluginServicePlatformSchema>;
export type PluginServiceProviderManifest = Static<typeof PluginServiceProviderManifestSchema>;
export type PluginServiceRuntimeKind = "managed-binary" | "host-node";
export type PluginProvidersManifest = Static<typeof PluginProvidersManifestSchema>;
export type PluginNetworkManifest = Static<typeof PluginNetworkManifestSchema>;
export type PluginBrowserManifest = Static<typeof PluginBrowserManifestSchema>;
export type PluginThemeManifest = Static<typeof PluginThemeManifestSchema>;
export type PluginThemeBubble = Static<typeof PluginThemeBubbleSchema>;
export type PluginThemePairing = Static<typeof PluginThemePairingSchema>;
export type PluginAppearanceImage = Static<typeof PluginAppearanceImageSchema>;
export type PluginBackgroundSurface = Static<typeof PluginBackgroundSurfaceSchema>;
export type PluginBackgroundManifest = Static<typeof PluginBackgroundManifestSchema>;
export type PluginOrnamentManifest = Static<typeof PluginOrnamentManifestSchema>;
export type PluginAppIconManifest = Static<typeof PluginAppIconManifestSchema>;
export type PluginManifestInput = Static<typeof PluginManifestSchema>;
export type PluginManifest = PluginManifestInput;
