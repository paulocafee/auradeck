/* Panel shared by every action. Values are only inserted as text. */
const byId = (id) => document.getElementById(id);
const HUE = "com.paulocafee.auradeck.hue";
const DIAL = ["liveSection", "stepSection"];
const SECTIONS = {
	"com.paulocafee.auradeck.color": ["colorSection"],
	"com.paulocafee.auradeck.apply-favorite": ["favoriteSection"],
	"com.paulocafee.auradeck.save-favorite": ["saveSection"],
	"com.paulocafee.auradeck.favorites": ["liveSection"],
	"com.paulocafee.auradeck.saturation": DIAL,
	"com.paulocafee.auradeck.brightness": DIAL,
	[HUE]: DIAL,
};
const PALETTE = ["#FF0000", "#FF6400", "#FFD000", "#00FF00", "#00FFFF", "#0000FF", "#8000FF", "#FF0080", "#FFFFFF"];
const MAX_STEP = 50;
const THUMB = 15;
const HELP_URL = "https://github.com/paulocafee/auradeck#readme";
const isHex = (value) => /^#[0-9a-f]{6}$/i.test(value ?? "");

function addButton(parent, text, onClick) {
	const button = document.createElement("button");
	button.type = "button";
	button.textContent = text;
	button.addEventListener("click", onClick);
	byId(parent).appendChild(button);
	return button;
}

function fill(select, items, selected) {
	select.replaceChildren(...items.map(({ hex, label }) => {
		const option = document.createElement("option");
		option.value = hex;
		option.textContent = label;
		return option;
	}));
	select.value = selected;
}

// Entry point called by the Stream Deck application.
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const { action, payload: initial } = JSON.parse(actionInfo);
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	const unit = action === HUE ? "°" : "%";
	let settings = initial?.settings ?? {};
	const emit = (event, payload) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ action, context: uuid, event, payload }));
	};
	const command = (payload) => emit("sendToPlugin", payload);
	const save = (patch) => {
		settings = { ...settings, ...patch };
		emit("setSettings", settings);
	};

	const showColor = (hex) => {
		byId("color").value = hex.toLowerCase();
		byId("hex").value = hex.toUpperCase();
	};
	const pickColor = (hex) => {
		byId("hexError").hidden = isHex(hex);
		if (isHex(hex)) save({ color: hex.toUpperCase() });
		showColor(settings.color ?? PALETTE[0]);
	};
	const showStep = (step) => {
		const ratio = (step - 1) / (MAX_STEP - 1);
		byId("step").value = String(step);
		byId("stepValue").textContent = `+/- ${step} ${unit}`;
		// Follows the thumb, whose center never reaches the ends of the track.
		byId("stepValue").style.left = `calc(${ratio * 100}% + ${THUMB / 2 - ratio * THUMB}px)`;
	};

	for (const hex of PALETTE) {
		const button = addButton("palette", "", () => pickColor(hex));
		button.className = "swatch";
		button.title = hex;
		button.style.backgroundColor = hex;
	}
	for (const section of SECTIONS[action] ?? []) byId(section).hidden = false;
	showColor(isHex(settings.color) ? settings.color : PALETTE[0]);
	showStep(Math.min(MAX_STEP, Math.max(1, Math.round(Number(settings.step ?? 5)) || 5)));
	byId("colorName").value = settings.name ?? "";
	byId("saveName").value = settings.name ?? "";

	byId("color").addEventListener("input", () => pickColor(byId("color").value));
	byId("hex").addEventListener("change", () => pickColor(`#${byId("hex").value.trim().replace("#", "")}`));
	for (const id of ["colorName", "saveName"]) byId(id).addEventListener("change", () => save({ name: byId(id).value.trim() }));
	byId("step").addEventListener("input", () => showStep(Number(byId("step").value)));
	byId("step").addEventListener("change", () => save({ step: Number(byId("step").value) }));
	byId("favorite").addEventListener("change", () => save({ favorite: byId("favorite").value }));
	byId("live").addEventListener("change", () => command({ command: "setLive", enabled: byId("live").checked }));
	byId("help").addEventListener("click", () => emit("openUrl", { url: HELP_URL }));
	byId("remove").addEventListener("click", () => {
		if (byId("saved").value) command({ command: "removeFavorite", hex: byId("saved").value });
	});

	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		command({ command: "refresh" });
	});
	socket.addEventListener("message", (event) => {
		const { event: name, payload } = JSON.parse(event.data);
		if (name !== "sendToPropertyInspector" || payload.event !== "panel") return;
		byId("live").checked = payload.live === true;
		byId("message").textContent = payload.message;
		const items = payload.favorites.map(({ hex, name: label }) => ({ hex, label: label === hex ? hex : `${label} (${hex})` }));
		fill(byId("saved"), items, "");
		const chosen = settings.favorite ?? "";
		const missing = chosen && !items.some(({ hex }) => hex === chosen) ? [{ hex: chosen, label: `${chosen} (deleted)` }] : [];
		fill(byId("favorite"), [{ hex: "", label: "Selected on the Favorites dial" }, ...items, ...missing], chosen);
	});
};
