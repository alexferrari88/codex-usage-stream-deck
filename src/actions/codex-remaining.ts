import streamDeck, {
  action,
  DidReceiveSettingsEvent,
  KeyAction,
  KeyDownEvent,
  SingletonAction,
  WillAppearEvent,
  WillDisappearEvent
} from "@elgato/streamdeck";

import {
  type DisplayMode,
  renderKeySvg,
  resolveDisplayMode,
  toSvgDataUrl,
  type UsageView
} from "../usage.js";

const POLL_INTERVAL_MS = 60_000;
const CODEX_USAGE_URL = "https://chatgpt.com/codex/cloud/settings/usage";

export type UsageProvider = {
  readUsage: () => Promise<UsageView>;
};

type UsageSettings = {
  displayMode?: DisplayMode;
};

@action({ UUID: "com.thealexferrari.codex-usage.usage" })
export class CodexRemainingAction extends SingletonAction<UsageSettings> {
  private timer: NodeJS.Timeout | undefined;
  private readonly displayModes = new WeakMap<KeyAction<UsageSettings>, DisplayMode>();
  private readonly settingVersions = new WeakMap<KeyAction<UsageSettings>, number>();

  constructor(
    private readonly usageProvider: UsageProvider,
    private readonly openUrl: (url: string) => Promise<void> = streamDeck.system.openUrl
  ) {
    super();
  }

  override async onWillAppear(ev: WillAppearEvent<UsageSettings>): Promise<void> {
    if (!ev.action.isKey()) return;

    const displayMode = resolveDisplayMode(ev.payload.settings.displayMode);
    this.displayModes.set(ev.action, displayMode);
    this.settingVersions.set(ev.action, 0);

    this.timer ??= setInterval(() => {
      void this.refreshVisibleActions();
    }, POLL_INTERVAL_MS);

    await this.setImageBestEffort(ev.action, toSvgDataUrl(renderKeySvg(null, displayMode)));
    await this.refreshAction(ev.action);
  }

  override onWillDisappear(ev: WillDisappearEvent<UsageSettings>): void {
    if (this.actions.next().done && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  override async onKeyDown(_ev: KeyDownEvent<UsageSettings>): Promise<void> {
    await this.openUrl(CODEX_USAGE_URL);
  }

  override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<UsageSettings>): Promise<void> {
    if (!ev.action.isKey()) return;

    this.displayModes.set(ev.action, resolveDisplayMode(ev.payload.settings.displayMode));
    this.settingVersions.set(ev.action, (this.settingVersions.get(ev.action) ?? 0) + 1);
    await this.refreshAction(ev.action);
  }

  private async refreshVisibleActions(): Promise<void> {
    const refreshes: Promise<void>[] = [];
    for (const visibleAction of this.actions) {
      if (visibleAction.isKey()) refreshes.push(this.refreshAction(visibleAction));
    }
    await Promise.all(refreshes);
  }

  private async refreshAction(keyAction: KeyAction<UsageSettings>): Promise<void> {
    const settingVersion = this.settingVersions.get(keyAction) ?? 0;
    const displayMode = this.displayModes.get(keyAction) ?? "usage";
    let image: string;
    try {
      image = toSvgDataUrl(renderKeySvg(await this.usageProvider.readUsage(), displayMode));
    } catch {
      image = toSvgDataUrl(renderKeySvg(null, displayMode));
    }

    if (this.settingVersions.get(keyAction) === settingVersion) {
      await this.setImageBestEffort(keyAction, image);
    }
  }

  private async setImageBestEffort(keyAction: KeyAction<UsageSettings>, image: string): Promise<void> {
    try {
      await keyAction.setImage(image);
    } catch {
      streamDeck.logger.warn("Could not update Codex remaining key image");
    }
  }
}
