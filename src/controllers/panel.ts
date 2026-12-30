import type { FavoriteStore } from "../favorites/favorite-store.js";
import { rgbToHex } from "../utils/color.js";
import type { RgbController } from "./rgb-controller.js";
import type { SettingsStore } from "./settings-store.js";

export type PanelMessage = {
	event: "panel";
	favorites: { hex: string; name: string }[];
	live: boolean;
	message: string;
};

/**
 * Answers the panel shared by every action. Settings of a single action go straight to Stream Deck.
 */
export class Panel {
	public constructor(
		private readonly rgb: RgbController,
		private readonly favorites: FavoriteStore,
		private readonly settings: Pick<SettingsStore, "update">,
	) {}

	/**
	 * Handles one command.
	 * @param payload Untrusted message.
	 * @returns What the panel must show, or undefined for an unknown command.
	 */
	public async handle(payload: unknown): Promise<PanelMessage | undefined> {
		const { command, enabled, hex } = (typeof payload === "object" && payload !== null ? payload : {}) as Record<string, unknown>;
		switch (command) {
			case "refresh":
				return this.state();
			case "setLive":
				await this.settings.update({ live: enabled === true });
				this.rgb.live = enabled === true;
				return this.state();
			case "removeFavorite":
				return this.state(typeof hex === "string" && await this.favorites.remove(hex)
					? "Favorito excluído."
					: "Não foi possível excluir: mantenha ao menos um favorito.");
			default:
				return undefined;
		}
	}

	private state(message = ""): PanelMessage {
		return {
			event: "panel",
			favorites: this.favorites.all.map(({ color, name }) => ({ hex: rgbToHex(color), name })),
			live: this.rgb.live,
			message,
		};
	}
}
