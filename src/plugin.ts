import streamDeck from "@elgato/streamdeck";

import { CodexUsageService } from "./app-server.js";
import { CodexRemainingAction } from "./actions/codex-remaining.js";

type GlobalSettings = {
  codexExecutablePath?: string;
};

const usageService = new CodexUsageService();

function applyGlobalSettings(settings: GlobalSettings): void {
  try {
    usageService.setExecutable(
      typeof settings.codexExecutablePath === "string"
        ? settings.codexExecutablePath
        : undefined
    );
  } catch {
    streamDeck.logger.error("The configured Codex executable path must be absolute");
  }
}

streamDeck.settings.onDidReceiveGlobalSettings((event) => {
  applyGlobalSettings(event.settings as GlobalSettings);
});
streamDeck.actions.registerAction(new CodexRemainingAction(usageService));
streamDeck.connect();

void streamDeck.settings.getGlobalSettings<GlobalSettings>()
  .then(applyGlobalSettings)
  .catch(() => {
    streamDeck.logger.warn("Could not read the plugin's global settings");
  });

process.once("exit", () => usageService.close());
