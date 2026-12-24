# Planet X

A game table you host yourself, for a Dungeon Master and their players: character sheets, 3D dice, a map
maker, a whiteboard with playing pieces, monsters, the story so far, table music and video calls.
Runs on Windows, Linux and Android, and in any browser. Made from Sol Light.

## Download

Get it from [Releases](https://github.com/AuroraDizon/planetx/releases): `PlanetX.exe` for Windows, `PlanetX-linux.tar.gz`
for Linux, `PlanetX.apk` for Android. Only the person who hosts the game needs to set anything up. The programs aren't
signed by a company, so Windows warns on the first start: **More info**, then **Run anyway**.

Setting up, inviting players and updating: **[docs/GUIDE.md](docs/GUIDE.md)**.

## What players can't see

Records whose key starts with `dm` (DM notes, hidden monsters, secret rolls, hidden pieces and covered
parts of maps) are never sent to players by the server, and the server refuses players' changes to what
belongs to the Dungeon Master. See `dm.go`.

## Building from source

Needs Go 1.24 or newer. Run `tools/stamp.sh` first: it sets the build number.

```sh
go build -o planetx .                                           # Linux
GOOS=linux GOARCH=arm64 go build -o planetx-arm64 .
GOOS=windows go build -ldflags "-H windowsgui" -o PlanetX.exe . # Windows app
GOOS=windows go build -o PlanetXServer.exe .                    # Windows server (with a console)
android/build.sh                                                # Android (the script says what it needs)
```

- `web/` is the app's screens, built into the program.
- `web-src/dice3d.js` is the 3D dice; `tools/build-dice.sh` bundles it with three.js and cannon-es.
- `tools/srd.py` makes `web/srd/` from the SRD 5.2.1 data.
- `tools/winres.py planetx.ico 1.1.0` remakes the Windows icon and version details.
- Leave Windows builds unstripped: stripped Go programs set off antivirus programs more often.

### Releases and one-click updates

Raise the version in `accounts.go`, `web/server.js` and `android/AndroidManifest.xml` (with a higher `versionCode`), and
remake the Windows details. Each release carries `PlanetX-update.json` (the version and the SHA-256 of each program) and
its signature, made with `go run ./tools/signrelease -key update.key -version 1.1.0 -out DIR FILE...`. The apps only install
what that key signed. To publish your own version, make a key with `-newkey` and put its public half in `update.go`,
and change `defaultUpdateRepo` in `blobs.go`. Never commit `update.key`, `android/key.jks` or `android/key.pass`.

`--edition locked` still exists from Sol Light (end-to-end encrypted rooms, home network and Tailscale
only), but the Dungeon Master features need the default, `--edition open`.

## Security problems

Please don't post them in public. See [SECURITY.md](SECURITY.md).

## License

MIT, see [LICENSE](LICENSE). Fonts and libraries: `web/fonts/LICENSES.txt`, `web/vendor/LICENSES.txt`.

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode. Planet X is not made or endorsed by Wizards of the Coast.
