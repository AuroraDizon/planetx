@echo off
rem The Planet X server on its own, for a computer that stays on.
rem You don't need this if you pressed "Host a game on this computer" in the Planet X app: the app
rem is then the server.
rem The first time, Windows asks about the firewall: allow Private networks.
rem Then open http://localhost:47902 on this PC and make the first account (the Dungeon Master).
rem Players in other homes: the shield button ^> Invite players shows how.
"%~dp0PlanetXServer.exe" --server --edition open --listen 0.0.0.0:47902
pause
