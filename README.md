# OpenBot WearOS

Talk to your [OpenBot](https://github.com/openbot-hub/openbot) bots from a Wear OS watch: scroll through them, read whole chats, dictate a message, check it and send it. Hold the side button to start talking to your default bot right away.

![The bot list, a dictated message and a chat on a Pixel Watch 3](docs/screens.png)

This is an unofficial project. It isn't made or supported by OpenBot or Google.

## What you need

- A Mac that runs OpenBot, with Node 24.2 or newer
- A watch with Wear OS 5 or newer
- [Tailscale](https://tailscale.com/download), so the watch can reach the Mac from anywhere
- `adb`: `brew install --cask android-platform-tools`
- Google Chrome, which draws the bot avatars. Without it, bots show their initial.

Tested with OpenBot 0.95.0 and a Pixel Watch 3.

## Set up

```sh
git clone https://github.com/RyanPeacan/OpenBot-WearOS.git
cd OpenBot-WearOS
node setup.mjs
```

Setup starts a small service on the Mac, asks before giving it a public address through [Tailscale Funnel](https://tailscale.com/kb/1223/funnel), pairs the watch, and installs and connects the app. Run it again after you update this repo, change your Node version or get a new watch.

If `adb` sees more than one watch, setup asks you to pick one with `ANDROID_SERIAL`. For the other `adb` commands here, add `-s <serial>` if several devices are connected.

A bot can only receive messages if **Local scripts** is on in its OpenBot permissions. The others are read-only.

If you have your own https address for the service on `127.0.0.1:28440`, pass it with `--url` and skip Tailscale.

### Set up with an agent

Copy this prompt into a coding agent that can run commands on your Mac:

```text
Set up OpenBot WearOS (https://github.com/RyanPeacan/OpenBot-WearOS) on this Mac and my Wear OS watch.

Clone the repo, read its README, and install with its setup.mjs instead of your own steps. Setup can't ask me questions while you run it, so ask me yourself and pass my answers as options.

1. Check what's missing: OpenBot, Node 24.2 or newer, Tailscale (installed and signed in), adb and Google Chrome. Ask me before you install anything.
2. Setup gives this Mac's service a public address through Tailscale Funnel. Explain that only my watch's key opens it, and ask if that's OK. If it is, run setup with --yes. If Tailscale prints a link to approve Funnel, stop setup, show me the link, and run it again once I've approved it.
3. If my watch isn't connected to adb, setup now stops and prints the steps to do on the watch. Walk me through them, then ask me for the code and the IP address and port on the Pair new device screen. Run setup again right away with --yes --pair <address> --code <code>. The code stops working when that screen closes.
4. Ask me if my bots show up on the watch. Then tell me:
   - how to let more bots receive messages, with Local scripts in OpenBot
   - how to start talking to one bot by holding the side button. This replaces the watch's assistant, so ask me before you change it.
   - how to remove everything

If the watch causes trouble:
- If it disconnects, ask me to wake it and check that Wireless debugging is still on. Don't keep retrying.
- If it's paired but not found, ask me for the address at the top of the Wireless debugging screen, run adb connect with it, then run setup again.
- If other devices are connected, use adb -s with the watch's serial.

Never read, print or send the key that setup makes.
```

### Side button

Touch and hold a bot in the list to make it the default. Then make Bots the watch's digital assistant. On a Pixel Watch, that's **Settings > Apps & notifications > Default apps > Digital assistant app > Default digital assistant app**. Or run:

```sh
adb shell cmd role add-role-holder android.app.role.ASSISTANT local.openbotwearos
```

This replaces Gemini on the button. Pick Gemini in the same setting to go back.

## How it works

```
watch app  --https-->  Tailscale Funnel  -->  service on the Mac  -->  OpenBot
```

- `app/` is the watch app, in Kotlin and Compose.
- `bridge/` is the service. It has no dependencies. It reads bots and chats from OpenBot's database, read-only, and sends messages through OpenBot's Local scripts API.
- `setup.mjs` and `setup/` install both.

| Request | Answer |
| --- | --- |
| `GET /bots` | The bots, latest message first |
| `GET /bots/<id>/messages?before=<message id>` | 30 messages, newest first |
| `POST /bots/<id>/messages` with `{"text", "id"}` | Sends a message. A repeated `id` is sent once. |
| `GET /avatars/<version>` | Every avatar in one PNG |

## Security

- The address is public, but the service refuses every request without your key. Setup makes that key on your Mac: 256 random bits, stored in `~/Library/Application Support/openbot-wearos/key` and in the app's private storage on the watch.
- Anyone with the key can read your bots' chats and message the bots that accept messages.
- If you lose the watch, run `node setup.mjs --new-key`. The old key stops working at once, even if you quit before the watch step.
- Only `adb` and the watch's own system can change which Mac the app talks to.

## Good to know

- OpenBot's database isn't a public API, so an OpenBot update can break this. If chats stop loading, look at the queries in `bridge/server.mjs`.
- The app checks for new messages only while it's open. It doesn't show notifications.
- Other apps on the watch can open a bot's chat with the link `openbot-wearos://chat/<bot ID>`.
- A new Funnel address can take a few minutes to work. Until then, the watch says it can't reach your Mac.
- By default, OpenBot accepts 30 messages per bot per hour this way.

## Development

You need JDK 21 and the Android SDK.

```sh
npm test
./gradlew assembleRelease
node setup.mjs --apk app/build/outputs/apk/release/app-release.apk
```

Your own build has another signature than the released app, so remove that one first: `adb uninstall local.openbotwearos`.

Run this once in your clone, so git refuses to commit or push your key, Tailscale address, computer name, home folder or global git email:

```sh
git config core.hooksPath .githooks
git config user.email <your GitHub no-reply address>
```

Without the second line, your global git email is on every commit, so every push is blocked. Add anything else you want kept out to `.git/info/private-terms`, one per line.

## Remove

```sh
node setup.mjs --remove
adb uninstall local.openbotwearos
```

## License

[PolyForm Noncommercial 1.0.0](LICENSE). The avatar code comes from OpenBot, which allows noncommercial use only. See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
