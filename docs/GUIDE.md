# Planet X guide

Planet X is a game table for a Game Master and their players: character sheets, dice, maps, a
whiteboard, the story, music and video calls. One computer **hosts** the game. Everyone else joins it
with a link.

1. [The Game Master: host the game](#1-the-game-master-host-the-game)
2. [Let players in other homes join](#2-let-players-in-other-homes-join)
3. [Players: join the game](#3-players-join-the-game)
4. [A tour of the tabs](#4-a-tour-of-the-tabs)
5. [Books and music](#5-books-and-music)
6. [Updates](#6-updates)
7. [Backups and a forgotten password](#7-backups-and-a-forgotten-password)
8. [Servers without the app](#8-servers-without-the-app)
9. [If something doesn't work](#9-if-something-doesnt-work)

## 1. The Game Master: host the game

1. Put `PlanetX.exe` somewhere it can stay, such as your Documents folder, and double-click it. If
   Windows says "Windows protected your PC", press **More info**, then **Run anyway**. (It says this
   about programs that aren't signed by a company.)
2. Press **Host a game on this computer**. If Windows asks about the firewall, allow **Private networks**.
3. Make your account. The first account is the Game Master.
4. Press **Start a new campaign** and give it a name.

The game is open while this computer is on and Planet X is running. Closing its window closes the game too, unless you turn on **Keep the game open for players when I close this window** in Settings.
In Settings, under This device, you can have Planet X start with Windows.

On Linux, unpack `PlanetX-linux.tar.gz`, run `./install-linux-app.sh`, and open Planet X from the apps
menu. The rest is the same.

## 2. Let players in other homes join

Planet X uses a free program called **Tailscale** for this. Only the computer that hosts the game needs
it. You don't change anything on your router, and your home address stays private.

1. In Planet X, press the shield button at the top. The **Invite players** page opens.
2. Press **Get Tailscale**, install it, and sign in with a Google, Microsoft or other account.
3. Back in Planet X, press **I've installed it**, then **Let players join from anywhere**.
4. The first time, press **Open Tailscale's page** and allow **Funnel** there. Planet X carries on by itself
   and then shows your game's web address. It stays the same from then on.
5. Pick the campaign, press **Copy an invitation**, and send it to your player.

Anyone who opens the address sees only a sign-in page, and making an account needs an invitation.
**Close it again** on the same page shuts the way in.

On Linux, run this once so that Planet X may use Tailscale: `sudo tailscale set --operator=$USER`

*Other ways.* If you own a domain name you can forward ports 80 and 443 on your router and run the
server with `--domain`; see section 8. Players on the same Wi-Fi can use the address shown under
"Players on the same Wi-Fi".

## 3. Players: join the game

- **Any browser:** open the link in the invitation and make an account. Nothing to install.
- **Windows or Linux app:** press **Join a game** and paste the invitation.
- **Android:** install `PlanetX.apk` (Android asks to allow installing from your browser or files app),
  press **Join a game** and paste the invitation. Or open the link in the browser and press **Open it in the
  Planet X app instead**.
- **iPhone or iPad:** open the link in Safari. Share, then Add to Home Screen, gives it an icon.

## 4. A tour of the tabs

| Tab | What it does |
|---|---|
| **DM Screen** | Only the Game Master has it. Every character at once with hit points, armour class and conditions, the encounter with its monsters, turn order, secret rolls, private notes and handouts. |
| **Story** | What happened, chapter by chapter, with pictures. The Game Master writes; players read, like and comment. A draft stays hidden until it's shared. |
| **Sheets** | Character sheets with the 2024 rules. Tap a number to roll it. More below. |
| **Abilities** | Cards with a button that says whatever you write on it, such as "Cast Speed". A card can have a song from the server, a whole folder of songs, or a Spotify link. A card can also change a character into another form. Pressing the button starts it, and a folder or a playlist starts on a random song. Spotify plays short previews until you sign in to it in its little player. |
| **Armory** | Weapons, armour and other things your group makes up. Choose the dice, bonuses, extra damage, what it changes and a picture, then **Give to…** a character: it shows up under their attacks by itself. The Game Master can keep one secret until it's found. |
| **Maps** | Paint land, water and roads, place mountains, trees, towns and dungeon walls, and write names. Rivers join where they meet. Walls go straight; hold Shift for exact angles, or choose Freehand. ⚙ changes the map's size, also later. Cover parts and uncover them as the party explores. |
| **Whiteboard** | Bring in a map or any picture, then put pictures and playing pieces on top and move them. Has a grid, a ruler, tokens for heroes and monsters, spell areas and fog of war. [More below](#the-map-tokens-spells-and-fog). |
| **Monsters** | Over 300 monsters to search. Add one to an encounter, show it to the players, or make your own. The **Monster manual** button opens the PDF you choose. |
| **Gallery** | Albums for drawings and photos. |
| **Party** | Who's who, the next session, quests, loot and the party's money. |
| **Library** | PDFs and ebooks. The **Player manual** button is here. The Game Master can sort everything into folders and menus. |
| **Notebook**, **Journal** | Shared notes, and a private journal that only you can read. |

### Character sheets

The whole sheet stays on the screen, and each part scrolls by itself. The ⛶ button beside the tabs hides
the chat and gives the sheet all the room.

- **New character** goes one step at a time: the idea, species, class, background, scores, training, gear, spells and
  story, with the character growing beside it. You can jump between steps, and closing it keeps what you chose.
  Nothing is filled in for you. **Suggest** puts the scores where the class uses them, if you want that. Moving
  somebody over from another sheet? **Type them in** takes any score, and so does **Edit** on the sheet later.
- **⚑ To finish** at the top of a sheet lists what hasn't been chosen yet. Characters from before version 1.2 are
  asked too: if something is in their numbers already, press **Already on the sheet**.
- **Feats and features** ask for what they let you choose, such as which skills or which score, and then change the
  sheet. Change a choice later in the Features tab. A feat you write yourself can change numbers too.
- **Buffs and debuffs.** *+ Buff* has the common ones, such as Bless, and makes your own. They count in every number
  and roll. Click one to pause it, × to end it.
- **Change any number.** Press **Edit**, then a skill or save, or **± Adjust the numbers**, to add to it or take from it for
  good. Rest the mouse on a number to see where it comes from.
- **Defenses** is a tab for resistances, immunities and weaknesses, also ones you name yourself. Choose the kind of
  damage beside the **Damage** button and they're counted for you.
- **Make it yours.** ⋯, **Make the sheet yours**: a colour, a picture behind it, which parts show, and boxes of your own.
- **Classes.** Press the line under the name to change class, subclass or levels at any time, or to add a second class
  (multiclass). **About** says what a class is and what every level gives.
- **Level up** shows everything you gain first, then asks for the choices that come with that level.
- **Spells.** The Spells tab shows yours, with their full text. **Choose spells** adds more. You can also type in a
  spell from your own book.
- **Other books.** The app only has the free rules, with one subclass for each class. You can type in any
  class, subclass, species, feat or spell by name and write or paste its text on your own sheet.
- **Forms.** For somebody who turns into something else: ⋯, **Forms**, **Another form**. A form has its own scores,
  armour, attacks, skills, features and spells. Name, story, gear, coins, conditions and spell slots are shared. Hit
  points and class levels are shared too, unless you tick that the form has its own. **Ability card for it** makes a
  button in Abilities that changes the character, and changes them back.
- **Hit points at 0.** Three failed death saves mark the character as dead. Three successes bring them back with 1 hit
  point.

### The map: tokens, spells and fog

All of this is on the **Whiteboard**. Press the map button to put a map underneath, and **#** for a grid.

- **Tokens.** Press ♟. Heroes and companions use the picture from their sheet. The Game Master can also add
  monsters there, or press **Put them on the map** in the encounter. Players move their own characters and
  companions; the Game Master moves everything.
- **Quick info.** Click a token. The Game Master sees its Armor Class, hit points, initiative, conditions,
  resistances, immunities and weaknesses, and can deal damage or open the stat block from there. Players only see a
  monster's name and conditions, and whether it's badly hurt.
- **Whose turn it is.** That token glows. Click a name in the turn order to find its token.
- **Spell areas.** Press 🔥, choose a sphere, cone, line or cube, or type a spell such as Fireball. Then click the
  map, and drag to aim a cone or line. Planet X lists who it reaches. The Game Master can press **Deal damage…** to roll
  saves and damage for all of them.
- **Fog of war** (Game Master). Press 🌫, then **Cover the whole map**. Clear it with a brush, a box or a free
  shape as the heroes explore. You see through the fog, players don't. Creatures standing in it are hidden from
  the players' map and turn order until you clear the fog over them. What's under the fog isn't sent to the players' devices
  at all, but a map they saw before you covered it is something they've already seen.

### Companions

A wolf, a familiar, a hired sword: press **New companion** in the Character sheets tab and pick a creature, or write
its numbers yourself. It has hit points, attacks to click, conditions and a token, and its own place in the turn order.

The Game Master chooses who controls it (🎮). That also works in the middle of a fight, for any monster in the
encounter: press 🎮 next to it and pick a player. Take it back the same way. To make a full character a companion, open
its **⋯** menu and tick **A companion**.

### Bring a character from D&D Beyond

1. On dndbeyond.com, open the character, press **Manage** beside the name, then **Export to PDF**.
2. In Planet X: Sheets, new character, **From D&D Beyond**, and choose that file.
3. Planet X shows what came across and what didn't before it adds the character.

Attacks you made up yourself aren't in that PDF. To bring them too, print the character's page with its Actions tab
showing (Ctrl+P, Save as PDF) and choose both files. The file is read on your own device, and Planet X never asks for
your D&D Beyond password. To bring in changes later, press ⋯ on the sheet and choose the new PDF.

**Dice.** Press the red die, pick your dice and roll. You can also type `/r 2d6+3` in the chat. The
Game Master can roll in secret. Colours and sounds are in Settings, under Dice. The Coin button flips a coin.
After a natural 20 to hit, the damage button beside it turns gold and rolls twice the dice by itself.

**Conditions of your own.** Press *+ Condition* on a sheet or the DM Screen, then *Your own condition*. Give it
a name, an icon and what it does, also to the numbers on the sheet. The whole campaign can use it from then on.

**More room.** Drag the line between the chat and the tabs to make either side wider. Double-click it for the
usual size.

**Pop out.** The ⧉ button beside the tabs opens the tab in a window of its own, for a second screen.
Phones don't have this.

**Music.** The ♪ button. While "For the whole table" is on, everyone hears what the Game Master
plays; each player can turn it down or mute it for themselves.

**Video call.** The camera button. Everyone in the campaign can join.

**Background.** Settings, under Glass & sky: pick your own picture, colours and theme.

## 5. Books and music

Hosting makes two folders for you, **Rulebooks** and **Table music**. Add files from the app (Library
or the music box, **Upload**), or put them straight in the folders. The shield button, then **Books
and music**, shows where they are and lets you add others: press **Choose a folder**, click your way to it, then **Use this folder**.

Put your own rulebook PDFs in Rulebooks, then press **Monster manual** or **Player manual** once and
pick which one it opens. Only share books that you're allowed to share. Planet X itself comes with the
free rules only (see the end of this page).

**Finding and adding books.** The **Library** tab is always there. Type in **Find a book by name** to look on every shelf
of the table. The Game Master adds books with **Add books**, or by dropping files from the computer onto the Library or an
open folder. ⇩ on a book downloads it, and everyone at the table can. In a folder, **By name** switches to newest first.

**Books from Sol Light.** If you have an account on a Sol Light server, press **Connect Sol Light** in the Library
and sign in once. Its menus and shelves then show up in your Library, and you can pick any book. Only you see them: the
sign-in stays on your device, and the game's host and the other players don't see what you read. This works in the
Planet X app, not in a browser at the game's address.

**A book on your own device.** In the Library, press **Open a file from this device** and pick a PDF, EPUB or text
file from any drive. Only you see it and nothing is uploaded. Pick the same file again later to carry on from your page.

**Keeping it tidy.** In the Library, the Game Master has two buttons. **Organize files** shows two folders side by
side: make folders, then move, rename, upload or delete. A manual button, a song or a menu keeps working after its file
is moved there. **Organize menus** makes a first page of your own, such as "Core rules" and "Adventures", and leaves the
files where they are.

## 6. Updates

From 1.1.0, Planet X looks for new versions by itself and shows a note when there's one. You can also
look in Settings, under Help and updates: **Check for updates**. That page also shows your version and build.

Press **Update now** in the note:

- **Windows and Linux app:** Planet X downloads the new version and checks that it's genuine. Press **Install
  now**, and it closes and opens again as the new version. If that one doesn't open within 90 seconds, the old
  one comes back by itself. Planet X must be in a folder of your own, not in Program Files.
- **Android:** the new app is downloaded, then Android asks you to install it. The first time, Android also
  asks you to allow Planet X to install apps.
- **Browsers:** nothing to install. Reload the page after the host has updated.

**The host should update first, between games:** players are cut off for a few seconds while the host's Planet X
opens again, and then come back by themselves. The separate server program (section 8) is updated by hand.

**By hand,** or from a version older than 1.1.0:

- **Windows:** unzip the new one and open its `PlanetX.exe`. It closes the older one by itself. Then delete the old file.
- **Linux:** close it, unpack the new file and run `./install-linux-app.sh` again.
- **Android:** install the new `PlanetX.apk` over the old one. Don't uninstall first.

Your campaigns, accounts and settings stay.

## 7. Backups and a forgotten password

Everything is in one folder: `%APPDATA%\Planet X\host` if you host from the app. Settings, This device
shows the exact place. Close Planet X and copy that folder to a USB stick now and then.

If a player forgets their password: shield button, **People**, the player's name, **New password**.

## 8. Servers without the app

You only need this for a computer that stays on by itself, such as a home server.

**A Windows server.** Put `PlanetXServer.exe`, `Start Planet X Server.bat` and `Run at startup.ps1` in a
folder. Double-click the `.bat` file, then open `http://localhost:47902`. To start it with Windows, right-click
`Run at startup.ps1` and choose Run with PowerShell as an administrator.

**A Linux server.** In the folder with the files (on a Raspberry Pi use `planetx-arm64`):

```sh
sudo install -m 755 planetx /usr/local/bin/planetx
sudo useradd --system --create-home --home-dir /var/lib/planetx planetx
sudo cp planetx.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now planetx
sudo tailscale set --operator=planetx      # lets Planet X open the way in through Tailscale
```

Then open `http://<its address>:47902`, make the first account and go on with section 2.

**Your own domain.** Point it at your home, forward TCP 80 and 443 and TCP+UDP 3480 on the router, and
add `--domain games.example.com` to the start line. HTTPS is set up by itself.

| Port | For |
|---|---|
| 47902 TCP | the game (the app uses the next free one if it's taken) |
| 3480 TCP and UDP | the relay for video calls (also the next free one) |
| 80, 443 TCP | only with `--domain` |

## 9. If something doesn't work

- **"That's only the code".** Send the whole invitation, not just the code. The link in it says where the
  game is.
- **A player on the same Wi-Fi can't get in.** On the Windows PC that hosts the game: shield button,
  **Invite players**, **Let players on this Wi-Fi in**, then Yes when Windows asks. Some guest Wi-Fi
  networks keep devices apart; use the normal one.
- **A player in another home can't get in.** An address that starts with `http://192.168` or `http://10.` only
  works on the host's own Wi-Fi. Follow section 2, then copy a new invitation.
- **The address starts with `10.2.` or looks odd.** That's usually a VPN's. The newest Planet X skips those. If
  a VPN is on, turn it off while you play, or allow LAN connections in it.
- **A player can't open the link.** Is the host computer on, awake and running Planet X? Is Tailscale
  signed in on it? Set the computer not to sleep during the game (Windows Settings, System, Power).
- **No camera or microphone in a browser.** Browsers only allow them at addresses that start with `https`,
  which the "Let players join from anywhere" address does. At the plain Wi-Fi address everything else works
  in a browser; for calls use the Windows, Linux or Android app.
- **No 3D dice.** Settings, Dice: 3D dice can be switched on there. A device without graphics support
  shows the result card only.
- **"A game is already running here".** The separate server program (section 8) is running on this
  computer. Open the game that's running, or start a separate one. For hosting from the app you don't need
  the server program: close its black window, or remove it from startup with
  `Unregister-ScheduledTask -TaskName 'Planet X Server'`.
- **Something else.** Settings, Help and updates, **Report a problem or suggest something** sends it to the Game Master
  with the technical details.

---

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the
Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative
Commons Attribution 4.0 International License, available at
https://creativecommons.org/licenses/by/4.0/legalcode. Planet X is not made or endorsed by Wizards of the Coast.
