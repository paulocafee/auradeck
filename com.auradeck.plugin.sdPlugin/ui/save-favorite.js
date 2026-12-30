window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const { action, payload: { settings = {} } } = JSON.parse(actionInfo);
	const byId = (id) => document.getElementById(id);
	const name = byId("name");
	const status = byId("status");
	const list = byId("favorites");
	name.value = typeof settings.name === "string" ? settings.name : "";
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	const send = (message) => {
		if (socket.readyState !== WebSocket.OPEN) {
			status.textContent = "Painel desconectado; reabra-o.";
			return false;
		}
		socket.send(JSON.stringify({ context: uuid, ...message }));
		return true;
	};

	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		send({ action, event: "sendToPlugin", payload: { command: "listFavorites" } });
	});
	name.addEventListener("change", () => {
		settings.name = name.value.trim();
		if (send({ event: "setSettings", payload: settings })) status.textContent = "Nome configurado para esta tecla.";
	});
	byId("remove").addEventListener("click", () => {
		if (list.value) send({ action, event: "sendToPlugin", payload: { command: "removeFavorite", hex: list.value } });
	});
	socket.addEventListener("message", (event) => {
		const { event: type, payload } = JSON.parse(event.data);
		if (type !== "sendToPropertyInspector" || payload.event !== "favorites") return;
		list.textContent = "";
		for (const favorite of payload.items) {
			const option = document.createElement("option");
			option.value = favorite.hex;
			option.textContent = favorite.name === favorite.hex ? favorite.hex : `${favorite.name} (${favorite.hex})`;
			list.appendChild(option);
		}
		status.textContent = payload.message;
	});
	socket.addEventListener("close", () => { status.textContent = "Painel desconectado; reabra-o."; });
};
