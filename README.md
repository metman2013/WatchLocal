# WatchLocal

A private dashboard for Amazfit watches. [Gadgetbridge](https://gadgetbridge.org) talks to
the watch, and WatchLocal stores and displays the data on your own computer. It uses no
cloud service and makes no outbound requests.

```
Amazfit watch --Bluetooth--> Gadgetbridge --> WatchLocal app --home Wi-Fi--> WatchLocal server
                             \_____ your Android phone _____/               (your computer)
```

It shows steps, heart rate, resting heart rate, sleep time, stress, blood oxygen and PAI.

The server runs on a computer. The Android app (in `android/`) asks Gadgetbridge to read the
watch, sends the result to the server, and shows the dashboard on your phone.

## Set it up

You need the watch, an Android phone, and a computer that runs
[Docker](https://docs.docker.com/get-docker/), both on your home network.

### 1. Start WatchLocal on the computer

```sh
git clone -b claude/beautiful-curie-1s86px https://github.com/metman2013/WatchLocal
cd WatchLocal
cp .env.example .env
```

Edit `.env`: set `TZ` to your time zone (for example `America/New_York`), and remove the `#`
from the last two lines so your phone can connect, choosing a long password. Then:

```sh
docker compose up -d --build
```

Open <http://localhost:8080> on the computer. Any username works; the password is the one you
chose. It says "No data yet" for now. Find the computer's address on your network
(`ipconfig` on Windows, `ip addr` on Linux, System Settings > Network on a Mac); it usually
looks like `192.168.1.20`. If your router can reserve that address, do so, so it stays the same.

#### With Portainer instead

Use this in place of the commands above:

1. Go to **Stacks > Add stack > Web editor** and paste
   [`docker-compose.portainer.yml`](docker-compose.portainer.yml).
2. Under **Environment variables**, add `WATCHLOCAL_PASSWORD` (a long password) and `TZ`
   (such as `America/New_York`). Add `WATCHLOCAL_PORT` if 8080 is already taken.
3. Deploy. The container downloads WatchLocal from GitHub the first time it starts, so nothing
   has to be built.

To update later, open **Containers**, select the WatchLocal container and choose **Recreate**.
Your history is in the `watchlocal-data` volume, so keep that volume if you ever remove the stack.

### 2. Connect the watch to Gadgetbridge

1. Pair the watch once with the Zepp app. Zepp OS watches get their auth key from this.
2. Get the key with Gadgetbridge's
   [pairing guide](https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/). Treat it
   like a password.
3. **Do not unpair the watch in Zepp**, which cancels the key. Just uninstall Zepp.
4. Install [Gadgetbridge](https://gadgetbridge.org), add the watch with the key, and check
   that it syncs.

### 3. Let Gadgetbridge export

Names can differ slightly between Gadgetbridge versions.

1. Settings > Automations > Auto export: tap **Export location** and create a file, for
   example `Gadgetbridge.db` in Downloads.
2. In the **Intent API** settings (under developer options), turn on:
   - Allow activity sync trigger
   - Broadcast on activity sync finish
   - Allow database export
   - Broadcast on database export

### 4. Install the WatchLocal app

Copy the APK to the phone and open it; Android asks you to allow installing from that source.
In the app:

1. Enter the computer's address (such as `192.168.1.20:8080`) and the password, and tap
   **Save settings**.
2. Tap **Choose export file** and pick the file from step 3. If it is not listed, open the
   menu at the top left of the file picker and choose Downloads.
3. Tap **Sync now**, then **Open dashboard**.
4. Turn on **Sync automatically about every hour**. Android decides the exact timing. If it
   stops, set battery use to unrestricted for both WatchLocal and Gadgetbridge.

### If something goes wrong

- **Could not reach WatchLocal:** open `http://ADDRESS:8080` in the phone's browser. If that
  fails too, check that both devices are on the same Wi-Fi (not a guest network) and that the
  computer's firewall allows port 8080.
- **Gadgetbridge did not make a new export:** recheck step 3, and that the app's chosen file is
  the export location.
- **The dashboard is empty after a sync:** open the watch in Gadgetbridge and check that it
  shows data there.

## Build the app yourself

Open the `android` folder in Android Studio, or with the Android SDK installed run
`./gradlew assembleDebug` there. The APK lands in `app/build/outputs/apk/debug/`. An APK built
on another machine is signed with a different key, so uninstall the old app before
installing it.

## Without the app

Exports can also arrive through a folder that [Syncthing](https://syncthing.net) shares with
the computer (set `WATCHLOCAL_INBOX_DIR` in `.env`), or by upload:

```sh
curl -u me -T Gadgetbridge.db http://ADDRESS:8080/api/import
```

Database and zip exports both work, and importing the same data twice is harmless. WatchLocal
keeps history that later disappears from Gadgetbridge.

To try the dashboard with invented data, run `python3 tests/fake_export.py inbox/demo.sqlite`.
Before using real data, stop WatchLocal and delete that file and the `data` folder.

## Privacy

- WatchLocal contacts no outside service. Your data is in the `data` folder on the computer.
- Until you change `.env`, only the computer itself can open the dashboard.
- Home use is plain HTTP: others on your Wi-Fi could in principle intercept it. Use a network
  you trust, and never forward the port to the internet. For access away from home use a VPN
  such as WireGuard or Tailscale.
- The app refuses plain HTTP to public internet addresses, and is excluded from phone backups
  because it stores the server password.

## Accessibility

The dashboard is built to meet WCAG 2.1 level AA, the standard US regulators use for web
accessibility under the ADA, plus the 2.2 AA additions. In particular:

- Everything works by keyboard. Each chart has a slider that reads out its values, and the
  same data as a table.
- Sleep stages differ by pattern as well as color. Light, dark and high-contrast modes work.
- It fits a 320-pixel-wide screen (or 400% zoom) without sideways page scrolling.

`tests/a11y.js` checks this in a real browser; its header says how to run it. Automated
checks cannot prove compliance: the dashboard has not yet been tested by people who use
screen readers or other assistive technology.

The Android app uses standard labeled controls, announces sync status, follows the phone's
text size and dark mode, and has touch targets at least 48dp tall. It has not been tested with
TalkBack yet.

## Limits

- **Sleep stages are estimates.** They use the same per-minute scores and thresholds as
  Gadgetbridge, whose source calls the thresholds arbitrary. Newer Gadgetbridge versions
  also save the watch's own sleep sessions; WatchLocal stores those undecoded for now.
- Table formats were checked against Gadgetbridge's December 2024 source, but so far
  tested only with synthetic data, not a real export.

## Development

The server uses only the Python standard library, and the app only Android's own. Run the
server tests with `python3 -m unittest`, and the app's with `./gradlew test lint` in `android/`.
