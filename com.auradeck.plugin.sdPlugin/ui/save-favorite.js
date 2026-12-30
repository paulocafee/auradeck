window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const settings = JSON.parse(actionInfo).payload.settings ?? {};
	const name = document.getElementById("name");
	const status = document.getElementById("status");
	name.value = typeof settings.name === "string" ? settings.name : "";
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	socket.addEventListener("open", () => socket.send(JSON.stringify({ event: registerEvent, uuid })));
	name.addEventListener("change", () => {
		if (socket.readyState !== WebSocket.OPEN) {
			status.textContent = "Painel desconectado; reabra-o para salvar o nome.";
			return;
		}
		socket.send(JSON.stringify({ event: "setSettings", context: uuid, payload: { ...settings, name: name.value.trim() } }));
		settings.name = name.value.trim();
		status.textContent = "Nome configurado para esta tecla.";
	});
	socket.addEventListener("close", () => { status.textContent = "Painel desconectado; reabra-o para salvar o nome."; });
};
