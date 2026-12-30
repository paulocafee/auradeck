import { config } from "@elgato/eslint-config";

export default [
	{ ignores: ["com.auradeck.plugin.sdPlugin/bin/**"] },
	...config.strict,
	{
		files: ["com.auradeck.plugin.sdPlugin/ui/**/*.js"],
		languageOptions: { globals: { document: "readonly", WebSocket: "readonly", window: "readonly" } },
		rules: { "jsdoc/require-jsdoc": "off" },
	},
	{
		files: ["**/*.ts"],
		rules: {
			"@typescript-eslint/explicit-member-accessibility": "off",
			"jsdoc/require-jsdoc": "off",
		},
	},
];
