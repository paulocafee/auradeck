import streamDeck, {
	action,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { RgbController } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";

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
			const result = await this.rgb.apply();
			if (result.state === "real" && result.accepted) await ev.action.showOk();
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isKey()) await this.paint(ev.action);
	}

	private async paint(key: KeyDownEvent["action"]): Promise<void> {
		const { hex, state, sending, accepted } = this.rgb.snapshot;
		const status = state === "error" ? "ERRO" : state === "connecting" ? "CONECTANDO" :
			state !== "real" ? "SIMULAÇÃO" : sending ? "ENVIANDO" : accepted ? "ACEITO" : "ADQUIRIDO";
		await key.setImage(`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144"><rect width="144" height="144" fill="#171717"/><rect x="12" y="12" width="120" height="55" rx="8" fill="${hex}"/></svg>`);
		await key.setTitle(`${hex}\n${status}`);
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
			const result = await this.rgb.applyRgb(this.favorites.current.color);
			if (result.state === "real" && result.accepted) {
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
			const added = await this.favorites.add(this.rgb.snapshot.hex, name);
			await ev.action.setTitle(added ? "Favorito\nSALVO" : "Já salvo");
			setTimeout(() => void ev.action.setTitle("Salvar\nfavorito").catch(logError), 2000);
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent<SaveSettings>): Promise<void> {
		if (ev.action.isKey()) await ev.action.setTitle("Salvar\nfavorito");
	}
}
