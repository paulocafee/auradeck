import {
	action,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { logError } from "../controllers/diagnostic-log.js";
import type { RgbController } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";
import { Painter } from "../ui/painter.js";
import { describeProblem, isOnDevices, type KeyView, renderKey } from "../ui/render.js";
import { hexToRgb, rgbToHex } from "../utils/color.js";

export type KeySettings = { color?: string; favorite?: string; name?: string };

const DEFAULT_COLOR = "#FF0000";
const MESSAGE_MS = 2000;

/**
 * Reads a stored color.
 * @param value Stored setting.
 * @returns Uppercase HEX, or undefined when it is not a color.
 */
function readHex(value: unknown): string | undefined {
	return typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toUpperCase() : undefined;
}

/**
 * A key that draws itself in its own color and reports a failed press.
 */
abstract class ColorKey extends SingletonAction<KeySettings> {
	private readonly painter = new Painter(logError);
	private readonly settings = new Map<string, KeySettings>();

	public constructor(protected readonly rgb: RgbController) {
		super();
		rgb.subscribe(() => this.repaint());
	}

	public override onDidReceiveSettings(ev: DidReceiveSettingsEvent<KeySettings>): void {
		this.settings.set(ev.action.id, ev.payload.settings);
		this.repaint();
	}

	public override async onKeyDown(ev: KeyDownEvent<KeySettings>): Promise<void> {
		try {
			if (!(await this.press(ev.payload.settings, ev.action.id))) await ev.action.showAlert();
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent<KeySettings>): Promise<void> {
		if (ev.action.isKey()) {
			this.settings.set(ev.action.id, ev.payload.settings);
			this.painter.forget(ev.action.id);
			this.paint(ev.action);
		}
	}

	public override onWillDisappear(ev: WillDisappearEvent<KeySettings>): void {
		this.painter.forget(ev.action.id);
		this.settings.delete(ev.action.id);
	}

	protected abstract press(settings: KeySettings, id: string): Promise<boolean>;

	protected abstract view(settings: KeySettings, id: string): KeyView;

	protected repaint(): void {
		for (const visible of this.actions) {
			if (visible.isKey()) this.paint(visible);
		}
	}

	private paint(key: KeyAction<KeySettings>): void {
		this.painter.paint(
			key.id,
			() => renderKey({ status: describeProblem(this.rgb.snapshot), ...this.view(this.settings.get(key.id) ?? {}, key.id) }),
			(image) => key.setImage(image),
		);
	}
}

/**
 * Applies the color chosen in its own panel.
 */
@action({ UUID: "com.auradeck.plugin.color" })
export class FixedColorKeyAction extends ColorKey {
	protected press({ color }: KeySettings): Promise<boolean> {
		return this.rgb.applyRgb(hexToRgb(readHex(color) ?? DEFAULT_COLOR));
	}

	protected view({ color, name }: KeySettings): KeyView {
		const hex = readHex(color) ?? DEFAULT_COLOR;
		return { active: isOnDevices(this.rgb.snapshot, hex), caption: name?.trim() || hex, hex };
	}
}

/**
 * Confirms the color shown on the dials.
 */
@action({ UUID: "com.auradeck.plugin.apply-color" })
export class ApplyColorKeyAction extends ColorKey {
	protected press(): Promise<boolean> {
		return this.rgb.apply();
	}

	protected view(): KeyView {
		const { snapshot } = this.rgb;
		const { hex, pending } = snapshot;
		return { active: isOnDevices(snapshot, hex), caption: pending ? "APLICAR" : hex, hex, icon: "check" };
	}
}

/**
 * Applies the favorite chosen in its panel, or the one selected on the dial.
 * The UUID is kept to preserve actions in user profiles.
 */
@action({ UUID: "com.auradeck.plugin.test-keypad" })
export class ApplyFavoriteKeyAction extends ColorKey {
	public constructor(
		rgb: RgbController,
		private readonly favorites: FavoriteStore,
	) {
		super(rgb);
		favorites.subscribe(() => this.repaint());
	}

	protected press(settings: KeySettings): Promise<boolean> {
		return this.rgb.applyRgb(hexToRgb(this.choose(settings).hex));
	}

	protected view(settings: KeySettings): KeyView {
		const { hex, name } = this.choose(settings);
		return { active: isOnDevices(this.rgb.snapshot, hex), caption: name, hex, icon: "star" };
	}

	private choose({ favorite }: KeySettings): { hex: string; name: string } {
		const fixed = readHex(favorite);
		const { all, current } = this.favorites;
		// A deleted favorite keeps working on the key that uses it.
		const found = fixed ? all.find(({ color }) => rgbToHex(color) === fixed) : current;
		return { hex: fixed ?? rgbToHex(current.color), name: found?.name ?? fixed! };
	}
}

/**
 * Saves the color shown on the dials.
 */
@action({ UUID: "com.auradeck.plugin.save-favorite" })
export class SaveFavoriteKeyAction extends ColorKey {
	private readonly messages = new Map<string, string>();

	public constructor(
		rgb: RgbController,
		private readonly favorites: FavoriteStore,
	) {
		super(rgb);
	}

	protected async press({ name }: KeySettings, id: string): Promise<boolean> {
		const result = await this.favorites.add(this.rgb.snapshot.hex, name);
		this.messages.set(id, { exists: "JÁ SALVO", renamed: "RENOMEADO", saved: "SALVO" }[result]);
		this.repaint();
		setTimeout(() => {
			this.messages.delete(id);
			this.repaint();
		}, MESSAGE_MS);
		return true;
	}

	protected view(_settings: KeySettings, id: string): KeyView {
		const { hex } = this.rgb.snapshot;
		const message = this.messages.get(id);
		return { caption: message ?? "SALVAR", hex, icon: message ? "check" : "plus", status: undefined };
	}
}
