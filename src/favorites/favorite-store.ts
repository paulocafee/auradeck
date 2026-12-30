import { hexToRgb, rgbToHex } from "../utils/color.js";
import { FAVORITE_COLORS, type FavoriteColor } from "./favorite-colors.js";

const LIMIT = 24;
export type SavedFavorite = { hex: string; name: string };
export type SaveResult = "exists" | "renamed" | "saved";

/**
 * Favorite colors shared by the actions.
 */
export class FavoriteStore {
	private items: FavoriteColor[] = [...FAVORITE_COLORS];
	private readonly listeners: (() => void)[] = [];
	private pending: Promise<void> = Promise.resolve();
	private selected = 0;

	public constructor(private readonly persist: (favorites: SavedFavorite[]) => Promise<void> = async () => {}) {}

	public get all(): readonly FavoriteColor[] {
		return this.items;
	}

	public get current(): FavoriteColor {
		return this.items[this.selected]!;
	}

	public get index(): number {
		return this.selected;
	}

	/**
	 * Saves a color, or renames it when it is already stored under another name.
	 * @param hex Color to save.
	 * @param name Optional name.
	 * @returns What was changed.
	 */
	public add(hex: string, name = ""): Promise<SaveResult> {
		return this.enqueue(async () => {
			const color = hexToRgb(hex);
			const normalizedName = name.trim();
			if (normalizedName.length > 32) {
				throw new Error("The name can have up to 32 characters.");
			}
			const existing = this.indexOf(hex);
			if (existing >= 0) {
				const renamed = normalizedName !== "" && normalizedName !== this.items[existing]!.name;
				if (renamed) {
					await this.replace(this.items.map((item, index) => (index === existing ? { ...item, name: normalizedName } : item)));
				}
				this.selected = existing;
				this.notify();
				return renamed ? "renamed" : "exists";
			}
			if (this.items.length >= LIMIT) {
				throw new Error(`Limit of ${LIMIT} favorites; delete one in the panel.`);
			}
			await this.replace([...this.items, { name: normalizedName || rgbToHex(color), color }]);
			this.selected = this.items.length - 1;
			this.notify();
			return "saved";
		});
	}

	/**
	 * Restores a persisted list, ignoring anything that is not a color.
	 * @param value Stored setting.
	 */
	public load(value: unknown): void {
		if (!Array.isArray(value)) {
			return;
		}

		const colors: FavoriteColor[] = [];
		for (const entry of value) {
			const hex = typeof entry === "string" ? entry : typeof entry === "object" && entry !== null && "hex" in entry ? entry.hex : undefined;
			if (typeof hex !== "string" || !/^#[\da-f]{6}$/i.test(hex) || colors.some((item) => rgbToHex(item.color) === hex.toUpperCase())) continue;
			const name = typeof entry === "object" && entry !== null && "name" in entry && typeof entry.name === "string" ? entry.name.trim() : "";
			colors.push(name && name.length <= 32 ? { name, color: hexToRgb(hex) } : this.named(hex));
		}
		if (colors.length) {
			this.items = colors.slice(0, LIMIT);
			this.selected = 0;
			this.notify();
		}
	}

	/**
	 * Moves the selection, wrapping around.
	 * @param steps Positive or negative number of positions.
	 * @returns The newly selected favorite.
	 */
	public move(steps: number): FavoriteColor {
		this.selected = (((this.selected + steps) % this.items.length) + this.items.length) % this.items.length;
		this.notify();
		return this.current;
	}

	public remove(hex: string): Promise<boolean> {
		return this.enqueue(async () => {
			const existing = this.indexOf(hex);
			if (existing < 0 || this.items.length === 1) return false;
			const next = this.items.filter((_, index) => index !== existing);
			await this.replace(next);
			this.selected = Math.min(this.selected > existing ? this.selected - 1 : this.selected, next.length - 1);
			this.notify();
			return true;
		});
	}

	/**
	 * Loads the stored list before any queued change runs.
	 * @param stored Pending stored setting.
	 * @returns Completion of the load.
	 */
	public restore(stored: Promise<unknown>): Promise<void> {
		return this.enqueue(async () => this.load(await stored));
	}

	public subscribe(listener: () => void): void {
		this.listeners.push(listener);
	}

	private enqueue<T>(operation: () => Promise<T>): Promise<T> {
		const result = this.pending.then(operation);
		this.pending = result.then(() => undefined, () => undefined);
		return result;
	}

	private indexOf(hex: string): number {
		return this.items.findIndex((item) => rgbToHex(item.color) === hex.toUpperCase());
	}

	private named(hex: string): FavoriteColor {
		const bundled = FAVORITE_COLORS.find((item) => rgbToHex(item.color) === hex.toUpperCase());
		return bundled ?? { name: hex.toUpperCase(), color: hexToRgb(hex) };
	}

	private notify(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	private async replace(items: FavoriteColor[]): Promise<void> {
		await this.persist(this.serialize(items));
		this.items = items;
	}

	private serialize(items: readonly FavoriteColor[]): SavedFavorite[] {
		return items.map((item) => ({ hex: rgbToHex(item.color), name: item.name }));
	}
}
