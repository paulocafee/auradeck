import streamDeck, {
	action,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { RgbController } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";
import { rgbToHex } from "../utils/color.js";
import { describeState } from "./color-dial-actions.js";

type JsonValue = Parameters<typeof streamDeck.ui.sendToPropertyInspector>[0];

function logError(error: unknown): void {
	void streamDeck.logger.error(error instanceof Error ? error.message : String(error));
}

@action({ UUID: "com.auradeck.plugin.apply-color" })
export class ApplyColorKeyAction extends SingletonAction {
	public constructor(private readonly rgb: RgbController) {
		super();
		rgb.subscribe(() => void this.repaint().catch(logError));
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		try {
			await (await this.rgb.apply() ? ev.action.showOk() : ev.action.showAlert());
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isKey()) await this.paint(ev.action);
	}

	private async paint(key: KeyDownEvent["action"]): Promise<void> {
		const { snapshot } = this.rgb;
		const { hex } = snapshot;
		await key.setImage(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#171717"/><rect x="12" y="12" width="120" height="55" rx="8" fill="${hex}"/></svg>`);
		await key.setTitle(`${hex}\n${describeState(snapshot)}`);
	}

	private async repaint(): Promise<void> {
		for (const key of this.actions) if (key.isKey()) await this.paint(key);
	}
}

// Keep the existing UUID to preserve actions in user profiles.
@action({ UUID: "com.auradeck.plugin.test-keypad" })
export class ApplyFavoriteKeyAction extends SingletonAction {
	public constructor(
		private readonly rgb: RgbController,
		private readonly favorites: FavoriteStore,
	) {
		super();
	}

	public override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		try {
			if (await this.rgb.applyRgb(this.favorites.current.color)) {
				await ev.action.showOk();
			} else {
				await ev.action.setTitle("Selecionado\nSEM ENVIO");
				setTimeout(() => void ev.action.setTitle("Aplicar\nfavorito").catch(logError), 2000);
			}
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isKey()) await ev.action.setTitle("Aplicar\nfavorito");
	}
}

type SaveSettings = { name?: string };

@action({ UUID: "com.auradeck.plugin.save-favorite" })
export class SaveFavoriteKeyAction extends SingletonAction<SaveSettings> {
	public constructor(
		private readonly rgb: RgbController,
		private readonly favorites: FavoriteStore,
	) {
		super();
	}

	public override async onKeyDown(ev: KeyDownEvent<SaveSettings>): Promise<void> {
		try {
			const name = typeof ev.payload.settings.name === "string" ? ev.payload.settings.name : "";
			const result = await this.favorites.add(this.rgb.snapshot.hex, name);
			await ev.action.setTitle({ exists: "Já salvo", renamed: "Favorito\nRENOMEADO", saved: "Favorito\nSALVO" }[result]);
			setTimeout(() => void ev.action.setTitle("Salvar\nfavorito").catch(logError), 2000);
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, SaveSettings>): Promise<void> {
		const payload = ev.payload as { command?: string; hex?: unknown } | null;
		let message = "";
		if (payload?.command === "removeFavorite" && typeof payload.hex === "string") {
			try {
				message = (await this.favorites.remove(payload.hex)) ? "Favorito excluído." : "Não foi possível excluir: mantenha ao menos um favorito.";
			} catch (error) {
				logError(error);
				message = "Falha ao salvar a exclusão.";
			}
		} else if (payload?.command !== "listFavorites") {
			return;
		}
		await streamDeck.ui.sendToPropertyInspector({
			event: "favorites",
			items: this.favorites.all.map(({ color, name }) => ({ hex: rgbToHex(color), name })),
			message,
		});
	}

	public override async onWillAppear(ev: WillAppearEvent<SaveSettings>): Promise<void> {
		if (ev.action.isKey()) await ev.action.setTitle("Salvar\nfavorito");
	}
}
