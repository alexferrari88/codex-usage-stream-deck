import assert from "node:assert/strict";
import test from "node:test";

import {
  renderKeySvg,
  renderUsageSvg,
  resolveDisplayMode,
  toSvgDataUrl,
  type UsageView
} from "../src/usage.js";

const available: UsageView = {
  remainingPercent: 75,
  resetAt: 1_786_000_000,
  stale: false
};

test("renders the approved 75% visual on a 72x72 grid", () => {
  const svg = renderUsageSvg(available);
  assert.match(svg, /viewBox="0 0 72 72"/);
  assert.match(svg, /font-size="8"[^>]*>CODEX LEFT</);
  assert.match(svg, /font-size="23"[^>]*>75%</);
  assert.match(svg, /id="remaining-fill"[^>]*width="42"[^>]*fill="#94e633"/);
  assert.match(svg, /fill="#09111d"/);
  assert.doesNotMatch(svg, /hsl\(/);
  assert.doesNotMatch(svg, /<title>/);
});

test("renders narrow and full progress widths accurately", () => {
  assert.match(renderUsageSvg({ ...available, remainingPercent: 7 }), /width="3\.92"/);
  const fullSvg = renderUsageSvg({ ...available, remainingPercent: 100 });
  assert.match(fullSvg, /width="56"/);
  assert.match(fullSvg, /font-size="20"[^>]*>100%</);
  assert.match(fullSvg, /id="remaining-fill"[^>]*fill="#33e67d"/);
});

test("changes the fill color continuously from red through orange to green", () => {
  const red = renderUsageSvg({ ...available, remainingPercent: 0 });
  const orange = renderUsageSvg({ ...available, remainingPercent: 50 });
  const green = renderUsageSvg({ ...available, remainingPercent: 100 });

  assert.match(red, /fill="#e63333"/);
  assert.match(orange, /fill="#e68c33"/);
  assert.match(green, /fill="#33e67d"/);
  assert.match(
    renderUsageSvg({ ...available, remainingPercent: 70 }),
    /fill="#b6e633"/
  );
});


test("renders unavailable state honestly", () => {
  const svg = renderUsageSvg(null);
  assert.match(svg, />\?%</);
  assert.match(svg, /id="remaining-fill"[^>]*width="0"[^>]*fill="#718096"/);
});

test("marks stale data without changing its primary number", () => {
  const svg = renderUsageSvg({ ...available, stale: true });
  assert.match(svg, />75%</);
  assert.match(svg, /aria-label="stale data"/);
  assert.match(svg, />STALE</);
});

test("defaults old and invalid settings to usage mode", () => {
  assert.equal(resolveDisplayMode(undefined), "usage");
  assert.equal(resolveDisplayMode("usage"), "usage");
  assert.equal(resolveDisplayMode("reset-exact"), "reset-exact");
  assert.equal(resolveDisplayMode("reset-countdown"), "reset-countdown");
  assert.equal(resolveDisplayMode("unknown"), "usage");
});

test("renders selected exact reset A1 in a requested timezone", () => {
  const resetAt = Date.UTC(2026, 7, 12, 9, 3) / 1000;
  const svg = renderKeySvg(
    { ...available, resetAt },
    "reset-exact",
    { timeZone: "UTC" }
  );

  assert.match(svg, /font-size="7"[^>]*>NEXT RESET</);
  assert.match(svg, /font-size="7"[^>]*>WED</);
  assert.match(svg, /font-size="15"[^>]*>12 AUG</);
  assert.match(svg, /font-size="13"[^>]*>09:03</);
  assert.doesNotMatch(svg, /CODEX LEFT|remaining-fill/);
});

test("renders countdown D in days and switches to hours under 24h", () => {
  const resetAtMs = Date.UTC(2026, 7, 12, 9, 3);
  const usage = { ...available, resetAt: resetAtMs / 1000 };

  const days = renderKeySvg(usage, "reset-countdown", {
    nowMs: Date.UTC(2026, 7, 6, 9, 6)
  });
  assert.match(days, /font-size="16"[^>]*>5 DAYS</);
  assert.match(days, /font-size="11"[^>]*>23H 57M</);

  const hours = renderKeySvg(usage, "reset-countdown", {
    nowMs: Date.UTC(2026, 7, 12, 4, 36)
  });
  assert.match(hours, /font-size="12"[^>]*>04 HOURS</);
  assert.match(hours, /font-size="12"[^>]*>27 MIN</);
});

test("renders honest unavailable states for both reset choices", () => {
  const exact = renderKeySvg(null, "reset-exact", { timeZone: "UTC" });
  const countdown = renderKeySvg(null, "reset-countdown", { nowMs: 0 });

  assert.match(exact, />---</);
  assert.match(exact, />-- ---</);
  assert.match(exact, />--:--</);
  assert.match(countdown, />RESET IN</);
  assert.match(countdown, />\?</);
  assert.doesNotMatch(exact + countdown, /75%/);
});

test("returns an encoded SVG data URL for setImage", () => {
  const dataUrl = toSvgDataUrl(renderUsageSvg(available));
  assert.ok(dataUrl.startsWith("data:image/svg+xml,"));
  assert.ok(dataUrl.includes("%3Csvg"));
});
