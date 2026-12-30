import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { replaceFile } from "../utils/replace-file.js";
import type { GlobalSettings } from "./settings-store.js";

const SETTINGS_FILE = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "AuraDeck", "settings.json");

/**
 * Copy of the plugin settings. Stream Deck erases its own when the plugin is uninstalled, which also happens on updates.
 */
export class SettingsBackup {
	public constructor(
		private readonly onError: (error: unknown) => void,
		private readonly path = SETTINGS_FILE,
	) {}

	/**
	 * Completes the settings kept by Stream Deck, which win when both have a value.
	 * @param stored Settings read from Stream Deck.
	 * @returns Settings to use.
	 */
	public async complete(stored: GlobalSettings): Promise<GlobalSettings> {
		try {
			const saved: unknown = JSON.parse(await readFile(this.path, "utf8"));
			return typeof saved === "object" && saved !== null && !Array.isArray(saved) ? { ...saved, ...stored } : stored;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.onError(error);
			return stored;
		}
	}

	/**
	 * Saves the copy. Never rejects: Stream Deck already has the settings.
	 * @param settings Complete settings.
	 */
	public async save(settings: GlobalSettings): Promise<void> {
		await replaceFile(this.path, `${JSON.stringify(settings, undefined, "\t")}\n`).catch(this.onError);
	}
}
