<p align="center"><img src="docs/screenshots/logo.png" width="180" alt="Planet X's logo: a shiny red metal twenty-sided die with a silver X and a tilted silver ring, inside a dark red metal circle"></p>

# Planet X

**A game table for Dungeons & Dragons that lives on your own computer.** Character sheets, 3D dice, a
map maker, a battle map with tokens and fog of war, monsters, the story so far, music and video calls, for
a Dungeon Master and players who live far apart.

One person hosts the game on a Windows or Linux PC. Everyone else opens a link, or uses the Windows, Linux
or Android app. There's no monthly fee, and the campaign stays on the host's computer.

Planet X is the far-off planet astronomers are still looking for. It's part of the
[Solless solar system](https://auroradizon.github.io) of apps, next to
[Sol Light](https://github.com/AuroraDizon/SolLight), the sun it was made from, and
[Mercury](https://github.com/AuroraDizon/Mercury).

> **Public beta.** Planet X works, but it's new. Expect rough edges, and please
> [report what you find](#reporting-problems).

![Four heroes on a bridge of floating stones, with the turn order above, the chat beside it and a big red d20 that just landed on 16](docs/screenshots/table.jpg)

## A look around

| | |
|---|---|
| ![Vesper Quill's character sheet](docs/screenshots/sheet.jpg) | ![Ability cards with pictures and buttons](docs/screenshots/abilities.jpg) |
| **Character sheets** Everything on one screen. Click a number to roll it | **Abilities** Buttons that say what you want, with a song if you like |
| ![A broken moon drawn in the map maker](docs/screenshots/maps.jpg) | ![The story, with a cracked moon at the top](docs/screenshots/story.jpg) |
| **Maps** Continents, islands and dungeons, drawn with a brush | **The story so far** Chapter by chapter, with pictures |

**The DM Screen.** Every hero at a glance, the fight, stat blocks, secret notes and secret rolls. Players
never see it.

![The Dungeon Master's screen, with the party, the encounter and a stat block](docs/screenshots/dm-screen.jpg)

**Dice that tumble across the table.** Everyone sees the same roll land.

![Eight red dice for a fireball, 22 in all](docs/screenshots/dice.jpg)

**One character, two forms.** For heroes who turn into something else: a second sheet, one press away.

![Solenne Ash as The Eclipse, with her other form's scores and attacks](docs/screenshots/second-form.jpg)

**On your phone too.**

![A character sheet, ability cards and the story on a phone](docs/screenshots/phone.jpg)

<sub>Everything in these pictures is made up: the players, the heroes and the poor moon.</sub>

## What's in it

**For players**
- Character sheets with the free 2024 rules, multiclassing, level-ups that show what you gain, death saves and spell slots
- A step-by-step character creator, and a list on the sheet of what isn't chosen yet
- Feats that ask for their choices and change the sheet, buffs and debuffs, and resistances, immunities and weaknesses
- An Armory for weapons and items you make up, and sheets in your own colours with boxes of your own
- Companions, from a wolf to a hired sword, with their own sheet, token and turn
- Your own ability scores: standard set, point buy, rolled or typed in. Nothing is filled in for you
- Bring in a character from D&D Beyond's own PDF export
- Ability cards that can roll dice, change your form and start a song from the server or Spotify

**For the Dungeon Master**
- Encounters with turn order, hit points and conditions that count down
- Over 300 monsters to search, and a form for making your own
- A map maker with coastlines, rivers, roads, walls, stamps and fog that you clear as the party explores
- Fog of war on the battle map. What's under it is never sent to the players' devices
- Click a token for its hit points, defenses and stat block, which players don't get to see
- Let a player control a creature, and take it back again
- Handouts, hidden pieces, secret rolls and private notes

**For the whole table**
- Whiteboards with a grid, a ruler and tokens that use the heroes' portraits. The one whose turn it is glows
- Spell areas on the map: spheres, cones, lines and cubes, and who they reach
- Chat, video calls, and music that everyone hears together
- Quests, shared treasure, the next session, a gallery, and a library for your own PDFs
- Tabs that pop out into their own window, for a second screen

## Download

Get the newest version from the [Releases page](https://github.com/AuroraDizon/planetx/releases/latest).

| Your device | File |
|---|---|
| **Windows** (host or player) | `PlanetX.exe` |
| **Linux** (host or player) | `PlanetX-linux.tar.gz` |
| **Android** (player) | `PlanetX.apk` |
| **iPhone, iPad, or any browser** (player) | Nothing. Open the invitation link |
| **A server without a screen** | `PlanetXServer.exe`, `planetx` or `planetx-arm64`. See [the guide](docs/GUIDE.md#8-servers-without-the-app) |

The other two files are for one-click updates. You don't need to download them.

**Windows will warn you** that the app is from an unknown publisher ("Windows protected your PC").
That's because Planet X isn't signed with a paid certificate, not because something is wrong. Press
**More info**, then **Run anyway**. All the source code is here if you'd like to check it or build it yourself.

## Getting started

1. **The host** opens Planet X and presses **Host a game on this computer**. The first account is the
   Dungeon Master.
2. Press **Start a new campaign**.
3. Press the shield button at the top to invite players. For players in other homes, Planet X walks you through
   **Tailscale**, a free program that only the host needs.
4. **Players** open the invitation link, or press **Join a game** in the app and paste it.

The whole story, with help for when something doesn't work: **[the guide](docs/GUIDE.md)**.

**Updates:** Planet X tells you when there's a new version, and one click installs it. The host should update first,
between games.

## Privacy

The campaign is kept on the host's computer. There are no ads and no tracking. Planet X asks GitHub
whether there's a new version. Tailscale carries the game to players in other homes, and Spotify and YouTube are only
used when somebody plays a link from them. Video calls ask Cloudflare's and
Google's public servers for the way from one home to another.

What the Dungeon Master hides (notes, hidden monsters, secret rolls, covered parts of maps) is never sent to
the players' devices, so it can't be peeked at. Whoever hosts the game can read the campaign. Journals are encrypted, so
only their owner can read them. There's more in [SECURITY.md](SECURITY.md).

## Known problems in the beta

- **Not signed on Windows**, so Windows warns on the first start (see [Download](#download)).
- **Free rules only.** One subclass for each class. You can type in anything from your own books.
- **Spotify** plays short previews until you sign in to it in its little player.
- **English only**, and Android has no pop-out windows.

## Reporting problems

- **On GitHub:** [open an issue](https://github.com/AuroraDizon/planetx/issues). Say which version (Settings, Help and
  updates) and what you did just before.
- **Chat with us** on [Discord](https://discord.gg/v7X4qz9tAx).
- **Security problems:** please don't post them in public. See [SECURITY.md](SECURITY.md).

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
- `tools/winres.py planetx.ico 1.3.0` remakes the Windows icon and version details.
- Leave Windows builds unstripped: stripped Go programs set off antivirus programs more often.

### Releases and one-click updates

Raise the version in `accounts.go`, `web/server.js` and `android/AndroidManifest.xml` (with a higher `versionCode`), and
remake the Windows details. Each release carries `PlanetX-update.json` (the version and the SHA-256 of each program) and
its signature, made with `go run ./tools/signrelease -key update.key -version 1.1.0 -out DIR FILE...`. The apps only install
what that key signed. To publish your own version, make a key with `-newkey` and put its public half in `update.go`,
and change `defaultUpdateRepo` in `blobs.go`. Never commit `update.key`, `android/key.jks` or `android/key.pass`.

Records whose key starts with `dm` are never sent to players, and the server refuses players' changes to what
belongs to the Dungeon Master. See `dm.go`.

`--edition locked` still exists from Sol Light (end-to-end encrypted rooms, home network and Tailscale
only), but the Dungeon Master features need the default, `--edition open`.

## License

MIT, by Solless. See [LICENSE](LICENSE). Fonts and libraries: `web/fonts/LICENSES.txt`, `web/vendor/LICENSES.txt`.

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode. Planet X is not made or endorsed by Wizards of the Coast.
