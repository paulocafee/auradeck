import { mkdir, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { rgbToHex, type RgbColor } from "../utils/color.js";

const ATTEMPTS = 3;

/** Read by other programs that want to follow the current color. */
export const COLOR_FILE = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "AuraDeck", "current-color.json");

/**
 * Publishes the last color accepted by ASUS. Its modification time tells readers which program changed last,
 * so reapplying the same color writes the file again.
 */
export class ColorFile {
	private pending: RgbColor | undefined;
	private writing: Promise<void> | undefined;

	public constructor(
		private readonly path = COLOR_FILE,
		private readonly onError: (error: unknown) => void = () => {},
		private readonly intervalMs = 200,
	) {}

	/**
	 * Never rejects. Colors published while a write is in progress collapse into the newest one.
	 * @param color Accepted color.
	 * @returns Settles when the newest color was written.
	 */
	public publish(color: RgbColor): Promise<void> {
		this.pending = color;
		this.writing ??= this.drain().finally(() => (this.writing = undefined));
		return this.writing;
	}

	private async drain(): Promise<void> {
		while (this.pending) {
			const color = this.pending;
			this.pending = undefined;
			try {
				await this.write(color);
			} catch (error) {
				this.onError(error);
			}
			await delay(this.intervalMs);
		}
	}

	private async write({ blue, green, red }: RgbColor): Promise<void> {
		const temporary = `${this.path}.tmp`;
		const content = { version: 1, hex: rgbToHex({ blue, green, red }), red, green, blue, updatedAt: new Date().toISOString() };
		await mkdir(dirname(this.path), { recursive: true });
		await writeFile(temporary, `${JSON.stringify(content)}\n`);
		// Replaced in one step, so readers never see half a file. Windows refuses while another program holds it.
		for (let attempt = 1; ; attempt++) {
			try {
				await rename(temporary, this.path);
				return;
			} catch (error) {
				if (attempt === ATTEMPTS) throw error;
				await delay(50);
			}
		}
	}
}
