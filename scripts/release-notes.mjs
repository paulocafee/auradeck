/* Checks that every version matches the tag and writes the release notes from the changelog. */
import { readFileSync, writeFileSync } from "node:fs";

const [tag = "", output = "release-notes.md"] = process.argv.slice(2);
const version = tag.replace(/^v/, "");
const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");

const found = {
	"package.json": JSON.parse(read("package.json")).version,
	"manifest.json": JSON.parse(read("com.auradeck.plugin.sdPlugin/manifest.json")).Version.replace(/\.0$/, ""),
	"AuraDeck.AsusBridge.csproj": /<Version>(.+)<\/Version>/.exec(read("src/asus-bridge/AuraDeck.AsusBridge.csproj"))?.[1],
};
for (const [file, value] of Object.entries(found)) {
	if (value !== version) throw new Error(`${file} has version ${value}, but the tag is ${tag}`);
}

const section = read("CHANGELOG.md")
	.split(/^## /m)
	.find((part) => part.startsWith(`${version}\n`));
if (!section) throw new Error(`CHANGELOG.md has no section for ${version}`);

writeFileSync(
	output,
	`### Novidades

${section.slice(version.length).trim()}

### Como instalar

1. Baixe o arquivo \`AuraDeck-${version}.streamDeckPlugin\` abaixo.
2. Dê dois cliques nele e confirme no Stream Deck.
3. Abra a categoria **AuraDeck** e arraste os controles para o seu perfil.

Requer Windows 10 ou superior, Stream Deck 7.1 ou superior e Armoury Crate com o GameSDK Service em execução. O .NET 10 Runtime x64 é recomendado.
`,
);
