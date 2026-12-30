import { appendFile, mkdir, rename, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import streamDeck from "@elgato/streamdeck";

const MAX_BYTES = 1_000_000;

/** Outside the plugin folder, which Stream Deck replaces on every update. */
export const LOG_FILE = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "AuraDeck", "logs", "auradeck.log");

/**
 * Appends lines to a file the user can open, keeping one previous file.
 */
export class FileLog {
	private lines: string[] = [];
	private writing: Promise<void> | undefined;

	public constructor(
		private readonly path: string,
		private readonly maxBytes = MAX_BYTES,
	) {}

	/**
	 * Never rejects: logging must not break the plugin.
	 * @param level Severity.
	 * @param message Text; line breaks are flattened.
	 * @returns Settles when the line was written.
	 */
	public write(level: string, message: string): Promise<void> {
		const now = new Date();
		const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().replace("T", " ").slice(0, 23);
		this.lines.push(`${local} ${level.padEnd(5)} ${message.replace(/\s*\r?\n\s*/g, " | ")}\n`);
		this.writing ??= this.drain().finally(() => (this.writing = undefined));
		return this.writing;
	}

	private async drain(): Promise<void> {
		await Promise.resolve();
		while (this.lines.length) {
			const text = this.lines.splice(0).join("");
			try {
				await mkdir(dirname(this.path), { recursive: true });
				const size = await stat(this.path).then((file) => file.size, () => 0);
				if (size > this.maxBytes) {
					await rename(this.path, this.path.replace(/\.log$/, ".old.log"));
				}
				await appendFile(this.path, text);
			} catch {
				// Stream Deck keeps its own copy of every line.
			}
		}
	}
}

let file: FileLog | undefined;

/**
 * Starts the file. Until then lines only go to the Stream Deck log, so tests never write to disk.
 */
export function startFileLog(): void {
	file ??= new FileLog(LOG_FILE);
}

export function logInfo(message: string): void {
	streamDeck.logger.info(message);
	void file?.write("INFO", message);
}

export function logError(error: unknown): void {
	const message = error instanceof Error ? error.message : String(error);
	streamDeck.logger.error(message);
	void file?.write("ERROR", message);
}
