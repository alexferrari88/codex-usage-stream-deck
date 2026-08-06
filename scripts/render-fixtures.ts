import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import {
  renderKeySvg,
  renderUsageSvg,
  type UsageView
} from "../src/usage.js";

const fixtureCases: ReadonlyArray<{ name: string; usage: UsageView | null }> = [
  { name: "75", usage: { remainingPercent: 75, resetAt: null, stale: false } },
  { name: "7", usage: { remainingPercent: 7, resetAt: null, stale: false } },
  { name: "100", usage: { remainingPercent: 100, resetAt: null, stale: false } },
  { name: "unavailable", usage: null },
  { name: "stale", usage: { remainingPercent: 75, resetAt: null, stale: true } }
];
const outputDirectory = path.resolve("screenshots");
await mkdir(outputDirectory, { recursive: true });

const cards: Buffer[] = [];
for (const fixture of fixtureCases) {
  const svg = renderUsageSvg(fixture.usage);
  await writeFile(path.join(outputDirectory, `${fixture.name}.svg`), svg);
  const png = await sharp(Buffer.from(svg)).resize(72, 72).png().toBuffer();
  await writeFile(path.join(outputDirectory, `${fixture.name}.png`), png);
  cards.push(await sharp(Buffer.from(svg)).resize(720, 720).png().toBuffer());
}

const gap = 24;
const contactWidth = cards.length * 720 + (cards.length - 1) * gap;
await sharp({ create: { width: contactWidth, height: 720, channels: 4, background: "#111827" } })
  .composite(cards.map((input, index) => ({ input, left: index * (720 + gap), top: 0 })))
  .png()
  .toFile(path.join(outputDirectory, "contact-sheet.png"));

const resetAtMs = Date.UTC(2026, 7, 12, 9, 3);
const resetUsage: UsageView = {
  remainingPercent: 75,
  resetAt: resetAtMs / 1000,
  stale: false
};
const resetCases = [
  {
    name: "reset-exact",
    svg: renderKeySvg(resetUsage, "reset-exact", { timeZone: "Europe/Amsterdam" })
  },
  {
    name: "reset-countdown-days",
    svg: renderKeySvg(resetUsage, "reset-countdown", {
      nowMs: Date.UTC(2026, 7, 6, 9, 6)
    })
  },
  {
    name: "reset-countdown-hours",
    svg: renderKeySvg(resetUsage, "reset-countdown", {
      nowMs: Date.UTC(2026, 7, 12, 4, 36)
    })
  }
] as const;
const resetCards: Buffer[] = [];
for (const resetCase of resetCases) {
  await writeFile(path.join(outputDirectory, `${resetCase.name}.svg`), resetCase.svg);
  const png = await sharp(Buffer.from(resetCase.svg)).resize(72, 72).png().toBuffer();
  await writeFile(path.join(outputDirectory, `${resetCase.name}.png`), png);
  resetCards.push(await sharp(Buffer.from(resetCase.svg)).resize(720, 720).png().toBuffer());
}
const resetContactWidth = resetCards.length * 720 + (resetCards.length - 1) * gap;
await sharp({ create: { width: resetContactWidth, height: 720, channels: 4, background: "#111827" } })
  .composite(resetCards.map((input, index) => ({ input, left: index * (720 + gap), top: 0 })))
  .png()
  .toFile(path.join(outputDirectory, "reset-contact-sheet.png"));

console.log(`Rendered ${fixtureCases.length} usage fixtures and ${resetCases.length} reset fixtures at 72x72, with vector-rendered 720x720 contact-sheet cards, in ${outputDirectory}`);
