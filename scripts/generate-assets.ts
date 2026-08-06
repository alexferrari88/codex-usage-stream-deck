import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { renderUsageSvg } from "../src/usage.js";

const root = path.resolve("com.thealexferrari.codex-usage.sdPlugin", "imgs");
await mkdir(path.join(root, "plugin"), { recursive: true });
await mkdir(path.join(root, "actions", "usage"), { recursive: true });

const glyph = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#fff" d="M13 10h38v8H21v28h30v8H13z"/><rect x="28" y="29" width="27" height="7" rx="3.5" fill="#fff"/></svg>`;
for (const [name, size] of [["category", 28], ["category@2x", 56]] as const) {
  await writeFile(path.join(root, "plugin", `${name}.svg`), glyph.replace("viewBox=\"0 0 64 64\"", `width="${size}" height="${size}" viewBox="0 0 64 64"`));
}
for (const [name, size] of [["action", 20], ["action@2x", 40]] as const) {
  await writeFile(path.join(root, "actions", "usage", `${name}.svg`), glyph.replace("viewBox=\"0 0 64 64\"", `width="${size}" height="${size}" viewBox="0 0 64 64"`));
}

const pluginIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect width="256" height="256" rx="42" fill="#09111d"/><path fill="#d7e0ea" d="M54 42h148v32H86v108h116v32H54z"/><rect x="109" y="117" width="109" height="27" rx="13.5" fill="#48d597"/></svg>`;
for (const size of [256, 512]) {
  await sharp(Buffer.from(pluginIcon)).resize(size, size).png().toFile(path.join(root, "plugin", size === 256 ? "plugin.png" : "plugin@2x.png"));
}

const unavailable = renderUsageSvg(null);
await writeFile(path.join(root, "actions", "usage", "key.svg"), unavailable);
await writeFile(path.join(root, "actions", "usage", "key@2x.svg"), unavailable.replace('width="72" height="72"', 'width="144" height="144"'));

console.log(`Generated manifest assets in ${root}`);
