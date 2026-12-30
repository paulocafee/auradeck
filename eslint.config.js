import { config } from "@elgato/eslint-config";

export default [
	...config.strict,
	{
		files: ["**/*.ts"],
		rules: {
			"@typescript-eslint/explicit-member-accessibility": "off",
			"jsdoc/require-jsdoc": "off",
		},
	},
];
