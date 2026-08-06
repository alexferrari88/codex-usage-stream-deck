# Codex Usage for Stream Deck

See how much of your Codex quota remains, or when its primary window resets, from a Stream Deck key. The plugin reads the quota through your locally installed and authenticated Codex CLI.

![Codex quota key at 75%, 7%, 100%, unavailable, and stale states](screenshots/contact-sheet.png)

![Exact and countdown views of the next quota reset](screenshots/reset-contact-sheet.png)

## What it shows

Add the **Codex Usage** action to a key, then choose one of three display modes in the property inspector:

- **Usage left** shows the percentage remaining and a colour-coded bar.
- **Reset: exact date and time** shows the next reset in the computer's local time zone.
- **Reset: time remaining** shows a countdown in days, hours, and minutes.

The key refreshes when it appears, when its mode changes, and every 60 seconds. Pressing it opens the Codex usage page in your browser.

The percentage is `100 - usedPercent` for the primary window in the Codex quota bucket returned by `account/rateLimits/read`. It is clamped to 0–100 and rounded to the nearest whole percentage for display. It is not a token count or spending balance. Both reset views use that primary window's reset timestamp.

If a refresh fails after a successful read, the key keeps the last value and marks it **STALE**. If no value is available, it shows `?%` or reset placeholders instead of guessing.

## Requirements

- Stream Deck 7.1 or later on macOS 13+ or Windows 10+
- A recent [Codex CLI](https://github.com/openai/codex) that provides `codex app-server --stdio`
- An authenticated Codex CLI session

Check the CLI before installing the plugin:

```sh
codex --version
codex app-server --help
codex login status
```

If the last command reports that you are not logged in, run `codex login` and complete its prompts. Do not enter credentials into the Stream Deck plugin.

## Install and set up

1. Download [`com.thealexferrari.codex-usage.streamDeckPlugin`](https://github.com/alexferrari88/codex-usage-stream-deck/releases/latest/download/com.thealexferrari.codex-usage.streamDeckPlugin).
2. Open the downloaded file and approve installation in Stream Deck.
3. Drag **Codex Usage → Codex Usage** onto a key.
4. Choose a display mode in the property inspector.

The plugin first tries the `codex` command available to the Stream Deck process. If the key stays unavailable, set **Codex executable** to an absolute path:

- macOS: run `command -v codex` in Terminal and paste the result.
- Windows: run `where.exe codex` in Command Prompt and paste an absolute `.cmd` or `.exe` path from the results.

The executable setting is global, so all Codex Usage keys use the same path. Relative paths are rejected. On Windows, configured paths containing `&`, `|`, `<`, `>`, `^`, `%`, or `!` are also rejected because the npm command shim must be launched through `cmd.exe`.

## Build from source

The project is configured and tested with Node.js 24 and npm. To build and package it:

```sh
npm ci
npm run test
npm run typecheck
npm run build
npm run validate
npm run pack
```

`npm run pack` writes `com.thealexferrari.codex-usage.streamDeckPlugin` in the repository root. Open that file to install the build. `npm run assets` regenerates the plugin icons, and `npm run render:fixtures` regenerates the screenshots.

## Troubleshooting

### The key shows `?%` or reset placeholders

1. Run `codex login status` in a terminal.
2. Run `codex app-server --stdio` to confirm your Codex CLI supports the local app server. Stop it with Ctrl+C after it starts.
3. Set the absolute Codex executable path in the key's property inspector. Stream Deck may have a different `PATH` from your terminal, especially when Codex was installed through a shell or version manager.

### The key says `STALE`

The latest read failed, so the plugin is showing its last successful snapshot. Check that the Codex CLI is still authenticated and reachable. The plugin retries on the next 60-second refresh.

### The reset is unavailable

The Codex app server did not return a reset timestamp for the primary window. Usage-left mode can still work when no reset timestamp is present.

## Local security and privacy boundary

The plugin spawns your configured Codex executable as `codex app-server --stdio` and exchanges JSON messages with it over the child process's standard input and output. It requests only `account/rateLimits/read` for the key display.

The plugin does not expose an HTTP service and does not need a proxy or hosted service. Authentication remains with your local Codex CLI; the plugin does not request, store, or print credentials. The Codex CLI may contact OpenAI as it normally does, and pressing the key opens `https://chatgpt.com/codex/cloud/settings/usage` in your browser.
