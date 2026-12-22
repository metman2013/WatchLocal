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

## Limits

- **Sleep is an estimate**: it counts minutes the watch marked with raw kinds 120 to 122.
  Deep, light and REM stages are not shown yet. The watch's own sleep sessions are stored
  undecoded so they can be added for past nights.
- Table names and units come from an existing
  [Gadgetbridge exporter](https://github.com/bentasker/gadgetbridge_to_influxdb), and have
  so far been tested only with synthetic data.

## Development

Python standard library only. Run the tests with `python3 -m unittest`.
