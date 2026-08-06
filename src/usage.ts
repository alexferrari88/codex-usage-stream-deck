export type UsageView = {
  remainingPercent: number;
  resetAt: number | null;
  stale: boolean;
};

export type DisplayMode = "usage" | "reset-exact" | "reset-countdown";

export type RenderOptions = {
  nowMs?: number;
  timeZone?: string;
};

export function resolveDisplayMode(value?: string): DisplayMode {
  return value === "reset-exact" || value === "reset-countdown" ? value : "usage";
}

function number(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function hslToHex(hue: number, saturationPercent: number, lightnessPercent: number): string {
  const saturation = saturationPercent / 100;
  const lightness = lightnessPercent / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const hueSection = hue / 60;
  const secondary = chroma * (1 - Math.abs(hueSection % 2 - 1));

  let red = 0;
  let green = 0;
  let blue = 0;
  if (hueSection < 1) [red, green] = [chroma, secondary];
  else if (hueSection < 2) [red, green] = [secondary, chroma];
  else if (hueSection < 3) [green, blue] = [chroma, secondary];
  else if (hueSection < 4) [green, blue] = [secondary, chroma];
  else if (hueSection < 5) [red, blue] = [secondary, chroma];
  else [red, blue] = [chroma, secondary];

  const offset = lightness - chroma / 2;
  const hex = (channel: number): string => Math.round((channel + offset) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${hex(red)}${hex(green)}${hex(blue)}`;
}

function progressFillColor(remainingPercent: number): string {
  const hue = remainingPercent <= 50
    ? remainingPercent * 0.6
    : 30 + (remainingPercent - 50) * 2.3;
  return hslToHex(hue, 78, 55);
}

export function renderUsageSvg(usage: UsageView | null): string {
  const available = usage !== null;
  const percentage = available ? Math.round(usage.remainingPercent) : null;
  const fillWidth = available ? 56 * usage.remainingPercent / 100 : 0;
  const valueFontSize = percentage === 100 ? 20 : 23;
  const fill = available ? progressFillColor(usage.remainingPercent) : "#718096";
  const stale = available && usage.stale;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" width="72" height="72" role="img" aria-label="Codex remaining ${percentage === null ? "unavailable" : `${percentage} percent`}${stale ? ", stale data" : ""}">
  <rect width="72" height="72" rx="7" fill="#09111d"/>
  <text x="36" y="13" fill="#d7e0ea" font-family="Arial, Helvetica, sans-serif" font-size="8" font-weight="700" letter-spacing="0.6" text-anchor="middle">CODEX LEFT</text>
  <text x="36" y="46" fill="#eaf2fb" font-family="Arial, Helvetica, sans-serif" font-size="${valueFontSize}" font-weight="700" text-anchor="middle">${percentage === null ? "?%" : `${percentage}%`}</text>
${stale ? `<g aria-label="stale data"><circle cx="18" cy="52" r="1.5" fill="#a8b3c2"/><text x="22" y="54" fill="#a8b3c2" font-family="Arial, Helvetica, sans-serif" font-size="5" font-weight="700" letter-spacing="0.4">STALE</text></g>` : ""}
  <rect x="8" y="59" width="56" height="6" rx="3" fill="#263548"/>
  <rect id="remaining-fill" x="8" y="59" width="${number(fillWidth)}" height="6" rx="3" fill="${fill}"/>
</svg>`;
}

type ResetDateParts = {
  weekday: string;
  date: string;
  time: string;
};

function formatResetDate(resetAt: number, timeZone?: string): ResetDateParts | null {
  const date = new Date(resetAt * 1000);
  if (!Number.isFinite(date.getTime())) return null;

  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string | undefined =>
    parts.find((candidate) => candidate.type === type)?.value;
  const weekday = part("weekday");
  const day = part("day");
  const month = part("month");
  const hour = part("hour");
  const minute = part("minute");
  if (!weekday || !day || !month || !hour || !minute) return null;

  return {
    weekday: weekday.toUpperCase(),
    date: `${day} ${month.toUpperCase()}`,
    time: `${hour}:${minute}`
  };
}

function resetFooter(stale: boolean): string {
  return stale
    ? `<text x="36" y="69" fill="#a8b3c2" font-family="Arial, Helvetica, sans-serif" font-size="4" font-weight="700" letter-spacing="0.4" text-anchor="middle">STALE</text>`
    : `<rect x="26" y="66" width="20" height="2" rx="1" fill="#49b8ff"/>`;
}

function renderExactResetSvg(usage: UsageView | null, timeZone?: string): string {
  const formatted = usage?.resetAt === null || usage === null
    ? null
    : formatResetDate(usage.resetAt, timeZone);
  const stale = usage?.stale === true;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" width="72" height="72" role="img" aria-label="${formatted ? `Codex next reset ${formatted.weekday} ${formatted.date} at ${formatted.time}${stale ? ", stale data" : ""}` : "Codex next reset unavailable"}">
  <rect width="72" height="72" rx="7" fill="#09111d"/>
  <text x="36" y="11" fill="#d7e0ea" font-family="Arial, Helvetica, sans-serif" font-size="7" font-weight="700" letter-spacing="0.6" text-anchor="middle">NEXT RESET</text>
  <text x="36" y="25" fill="${formatted ? "#49b8ff" : "#718096"}" font-family="Arial, Helvetica, sans-serif" font-size="7" font-weight="700" letter-spacing="0.6" text-anchor="middle">${formatted?.weekday ?? "---"}</text>
  <text x="36" y="44" fill="${formatted ? "#eaf2fb" : "#718096"}" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="700" text-anchor="middle">${formatted?.date ?? "-- ---"}</text>
  <text x="36" y="61" fill="${formatted ? "#a8b7c8" : "#718096"}" font-family="Arial, Helvetica, sans-serif" font-size="13" font-weight="700" text-anchor="middle">${formatted?.time ?? "--:--"}</text>
  ${resetFooter(stale)}
</svg>`;
}

function pad2(value: number): string {
  return value.toString().padStart(2, "0");
}

function renderCountdownResetSvg(usage: UsageView | null, nowMs: number): string {
  const resetAt = usage?.resetAt ?? null;
  const available = resetAt !== null;
  const remainingMinutes = available
    ? Math.max(0, Math.floor((resetAt * 1000 - nowMs) / 60_000))
    : 0;
  const stale = usage?.stale === true;

  let primary = "?";
  let secondary = "UNAVAILABLE";
  let primaryFontSize = 24;
  let secondaryFontSize = 7;
  if (available && remainingMinutes >= 24 * 60) {
    const days = Math.floor(remainingMinutes / (24 * 60));
    const remainder = remainingMinutes % (24 * 60);
    const hours = Math.floor(remainder / 60);
    const minutes = remainder % 60;
    primary = `${days} ${days === 1 ? "DAY" : "DAYS"}`;
    secondary = `${pad2(hours)}H ${pad2(minutes)}M`;
    primaryFontSize = 16;
    secondaryFontSize = 11;
  } else if (available) {
    const hours = Math.floor(remainingMinutes / 60);
    const minutes = remainingMinutes % 60;
    primary = `${pad2(hours)} ${hours === 1 ? "HOUR" : "HOURS"}`;
    secondary = `${pad2(minutes)} MIN`;
    primaryFontSize = 12;
    secondaryFontSize = 12;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" width="72" height="72" role="img" aria-label="Codex reset ${available ? `in ${primary} ${secondary}${stale ? ", stale data" : ""}` : "time unavailable"}">
  <rect width="72" height="72" rx="7" fill="#09111d"/>
  <text x="36" y="13" fill="#d7e0ea" font-family="Arial, Helvetica, sans-serif" font-size="8" font-weight="700" letter-spacing="0.6" text-anchor="middle">RESET IN</text>
  <text x="36" y="40" fill="${available ? "#eaf2fb" : "#718096"}" font-family="Arial, Helvetica, sans-serif" font-size="${primaryFontSize}" font-weight="700" text-anchor="middle">${primary}</text>
  <text x="36" y="58" fill="${available ? "#a8b7c8" : "#718096"}" font-family="Arial, Helvetica, sans-serif" font-size="${secondaryFontSize}" font-weight="700" text-anchor="middle">${secondary}</text>
  ${resetFooter(stale)}
</svg>`;
}

export function renderKeySvg(
  usage: UsageView | null,
  mode: DisplayMode = "usage",
  options: RenderOptions = {}
): string {
  if (mode === "reset-exact") return renderExactResetSvg(usage, options.timeZone);
  if (mode === "reset-countdown") {
    return renderCountdownResetSvg(usage, options.nowMs ?? Date.now());
  }
  return renderUsageSvg(usage);
}

export function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
