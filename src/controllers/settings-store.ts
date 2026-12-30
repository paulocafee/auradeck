export type GlobalSettings = Record<string, unknown>;

/**
 * Merges values into the plugin settings. Nothing is written before the stored values are read,
 * so an early save cannot erase them.
 */
export class SettingsStore {
	private data: GlobalSettings = {};
	private queue: Promise<unknown> = Promise.resolve();
	private ready: Promise<void> | undefined;

	public constructor(
		private readonly read: () => Promise<GlobalSettings>,
		private readonly write: (settings: GlobalSettings) => Promise<void>,
	) {}

	/**
	 * Reads the stored values, retrying on the next call after a failure.
	 * @returns Current settings.
	 */
	public async load(): Promise<GlobalSettings> {
		this.ready ??= this.read().then((stored) => {
			this.data = { ...stored };
		});
		try {
			await this.ready;
		} catch (error) {
			this.ready = undefined;
			throw error;
		}
		return this.data;
	}

	public update(patch: GlobalSettings): Promise<void> {
		const result = this.queue.then(async () => {
			const next = { ...(await this.load()), ...patch };
			await this.write(next);
			this.data = next;
		});
		this.queue = result.catch(() => undefined);
		return result;
	}
}
