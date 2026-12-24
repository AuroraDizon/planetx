# Security

Planet X runs on people's own computers, so security problems matter.

## Reporting a problem

Please **don't open a public issue** for a security problem. Use GitHub's private reporting instead: the
**Security** tab of this repository, then **Report a vulnerability**. Say what you found, how to make it happen, and
which build (Settings, Help and updates shows it). This is a small volunteer project, so please allow a few days.

Only the newest release gets fixes. The app tells you when there's a new one.

## How Planet X protects things

- **Passwords** are stored as salted PBKDF2-SHA256 hashes.
- **What the Dungeon Master hides** (notes, hidden monsters, secret rolls, covered parts of maps) is never sent to
  players by the server. The computer that hosts the game can read the campaign.
- **Journals** are end-to-end encrypted.
- **The Library's file organizer** only reaches the library folders. Other server folders and the Terminal are for the
  server's admin, and are off until switched on.
- **The Windows and Linux apps** answer only on this computer (127.0.0.1), and only to their own window.
- **Updates** are only installed if the release is signed with the project's update key.
