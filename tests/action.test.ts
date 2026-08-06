import assert from "node:assert/strict";
import test from "node:test";

import type {
  DidReceiveSettingsEvent,
  KeyAction,
  KeyDownEvent,
  WillAppearEvent,
  WillDisappearEvent
} from "@elgato/streamdeck";
import { CodexRemainingAction, type UsageProvider } from "../src/actions/codex-remaining.js";

const usage = {
  remainingPercent: 75,
  resetAt: 1_786_000_000,
  stale: false
};

function provider(result = usage): UsageProvider & { reads: number } {
  return {
    reads: 0,
    async readUsage() {
      this.reads += 1;
      return result;
    }
  };
}

function key(images: string[] = []): KeyAction {
  return {
    isKey: () => true,
    setImage: async (image: string) => { images.push(svgFromDataUrl(image)); }
  } as unknown as KeyAction;
}

function appearance(
  action: KeyAction,
  displayMode?: "usage" | "reset-exact" | "reset-countdown"
): WillAppearEvent {
  return {
    action,
    payload: { settings: displayMode === undefined ? {} : { displayMode } }
  } as unknown as WillAppearEvent;
}

function svgFromDataUrl(value: string): string {
  return decodeURIComponent(value.slice(value.indexOf(",") + 1));
}

test("starts the poll timer before the appearance refresh can yield", async () => {
  const usageProvider = provider();
  let releaseImage!: () => void;
  const firstImage = new Promise<void>((resolve) => { releaseImage = resolve; });
  const actionKey = {
    isKey: () => true,
    setImage: () => firstImage
  } as unknown as KeyAction;
  const action = new CodexRemainingAction(usageProvider);

  try {
    const appearanceRefresh = action.onWillAppear(appearance(actionKey));
    assert.ok((action as unknown as { timer?: NodeJS.Timeout }).timer);
    releaseImage();
    await appearanceRefresh;
    assert.equal(usageProvider.reads, 1);
  } finally {
    action.onWillDisappear({ action: actionKey } as unknown as WillDisappearEvent);
  }
});

test("opens the Codex usage page on key down without refreshing", async () => {
  const usageProvider = provider();
  const openedUrls: string[] = [];
  const action = new CodexRemainingAction(usageProvider, async (url) => {
    openedUrls.push(url);
  });

  await action.onKeyDown({ action: key() } as KeyDownEvent);

  assert.deepEqual(openedUrls, ["https://chatgpt.com/codex/cloud/settings/usage"]);
  assert.equal(usageProvider.reads, 0);
});

test("keeps display modes isolated per key", async () => {
  const usageImages: string[] = [];
  const exactImages: string[] = [];
  const countdownImages: string[] = [];
  const usageKey = key(usageImages);
  const exactKey = key(exactImages);
  const countdownKey = key(countdownImages);
  const action = new CodexRemainingAction(provider());

  try {
    await action.onWillAppear(appearance(usageKey));
    await action.onWillAppear(appearance(exactKey, "reset-exact"));
    await action.onWillAppear(appearance(countdownKey, "reset-countdown"));

    assert.match(usageImages.at(-1) ?? "", /CODEX LEFT/);
    assert.match(exactImages.at(-1) ?? "", /NEXT RESET/);
    assert.match(countdownImages.at(-1) ?? "", /RESET IN/);
  } finally {
    for (const actionKey of [usageKey, exactKey, countdownKey]) {
      action.onWillDisappear({ action: actionKey } as unknown as WillDisappearEvent);
    }
  }
});

test("refreshes a key immediately when its display mode changes", async () => {
  const images: string[] = [];
  const actionKey = key(images);
  const action = new CodexRemainingAction(provider());

  await action.onDidReceiveSettings({
    action: actionKey,
    payload: { settings: { displayMode: "reset-exact" } }
  } as unknown as DidReceiveSettingsEvent);

  assert.match(images.at(-1) ?? "", /NEXT RESET/);
});

test("renders unavailable when the provider has no quota snapshot", async () => {
  const images: string[] = [];
  const actionKey = key(images);
  const action = new CodexRemainingAction({
    readUsage: async () => { throw new Error("not authenticated"); }
  });

  try {
    await action.onWillAppear(appearance(actionKey));
    assert.match(images.at(-1) ?? "", />\?%</);
  } finally {
    action.onWillDisappear({ action: actionKey } as unknown as WillDisappearEvent);
  }
});
