# WatchLocal

A private dashboard for Amazfit watches. [Gadgetbridge](https://gadgetbridge.org) talks to
the watch, and WatchLocal stores and displays the data on your own computer. It uses no
cloud service and makes no outbound requests.

```
Amazfit watch --Bluetooth--> Gadgetbridge (Android) --export file--> WatchLocal (Docker)
```

It shows steps, heart rate, resting heart rate, sleep time, stress, blood oxygen and PAI.

## Run it

```sh
cp .env.example .env      # set TZ to your time zone, e.g. America/New_York
docker compose up -d --build
```

Open <http://localhost:8080>. To see it with invented data first:

```sh
python3 tests/fake_export.py inbox/demo.sqlite
```

Before using real data, stop it and delete `inbox/demo.sqlite` and the `data` folder.

## Connect the watch

1. **Pair once with the Zepp app.** Zepp OS watches need an auth key that is created when
   the official app first pairs with the watch.
2. **Get the auth key** using Gadgetbridge's
   [pairing guide](https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/).
   Treat the key like a password.
3. **Do not unpair the watch inside Zepp**, because that invalidates the key. Once you have
   the key, uninstall Zepp or stop it from running, so it does not compete for the watch.
4. **Add the watch in Gadgetbridge** with that key.
5. **Turn on automatic database export** in Gadgetbridge's settings, under Automations.

## Get exports into WatchLocal

**Synced folder (recommended).** Point Gadgetbridge's export at a folder that
[Syncthing](https://syncthing.net) shares with your computer, and set
`WATCHLOCAL_INBOX_DIR` in `.env` to that folder. New and changed files are imported
automatically, about 15 to 30 seconds after they stop changing.

**Upload.** With a password set (below), any tool can send an export:

```sh
curl -u me -T Gadgetbridge http://YOUR-COMPUTER:8080/api/import
```

Database and zip exports both work. Importing the same data twice is harmless, and
WatchLocal keeps history that later disappears from Gadgetbridge.

## View it from your phone

By default only the computer running it can open the dashboard. To allow your home
network, set both `WATCHLOCAL_BIND=0.0.0.0` and `WATCHLOCAL_PASSWORD` in `.env`. Any
username works. This is plain HTTP, so use it only on a network you trust and never
forward the port to the internet; for remote access use a VPN such as WireGuard.

## Accessibility

The dashboard is built to meet WCAG 2.1 level AA, the standard US regulators use for web
accessibility under the ADA, plus the 2.2 AA additions. In particular:

- Everything works by keyboard. Each chart has a slider that reads out its values, and the
  same data as a table.
- Sleep stages differ by pattern as well as color. Light, dark and high-contrast modes work.
- It fits a 320-pixel-wide screen (or 400% zoom) without sideways page scrolling.

`tests/a11y.js` checks this in a real browser; its header says how to run it. Automated
checks cannot prove compliance: the dashboard has not yet been tested by people who use
screen readers or other assistive technology. An Android app, once there is one, must meet
the same standard, including TalkBack, large text and 48dp touch targets.

## Limits

- **Sleep stages are estimates.** They use the same per-minute scores and thresholds as
  Gadgetbridge, whose source calls the thresholds arbitrary. Newer Gadgetbridge versions
  also save the watch's own sleep sessions; WatchLocal stores those undecoded for now.
- Table formats were checked against Gadgetbridge's December 2024 source, but so far
  tested only with synthetic data, not a real export.

## Development

Python standard library only. Run the tests with `python3 -m unittest`.
