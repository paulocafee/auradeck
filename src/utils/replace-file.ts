import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const ATTEMPTS = 3;

/**
 * Replaces a file in one step, so readers never see half of it.
 * @param path Destination; its folder is created when missing.
 * @param text New content.
 */
export async function replaceFile(path: string, text: string): Promise<void> {
	const temporary = `${path}.tmp`;
	await mkdir(dirname(path), { recursive: true });
	await writeFile(temporary, text);
	// Windows refuses while another program holds the file.
	for (let attempt = 1; ; attempt++) {
		try {
			await rename(temporary, path);
			return;
		} catch (error) {
			if (attempt === ATTEMPTS) throw error;
			await delay(50);
		}
	}
}
