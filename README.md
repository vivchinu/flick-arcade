# Flick Arcade

Open the game on a big screen, scan the QR code, and your phone becomes the
motion controller. Nothing to install on the phone.

| Game  | How you play |
| ----- | ------------ |
| Blade | Swing to slice balls, hold the blade still to block bolts, avoid bombs |
| Range | Point and tap to shoot ducks and balloons, spare the bears, flick the phone up to reload |
| Rings | Tilt to fly over the front line and through the rings, hold the screen to boost. The guns fire by themselves at balloons and red planes in front of you |

After picking a game, players can swap their sword (7), gun (2) or plane (3) on
the phone.

## Play

Open **https://vivchinu.github.io/flick-arcade/** on the laptop or TV, click
"Turn on sound and full screen", then scan the code with a phone.

The big screen's page runs the game and phones connect straight to it, so there
is no server to keep running. The free [PeerJS](https://peerjs.com) service
introduces the two, and passes the data along on networks that block direct
links. Both devices need internet to join. The same Wi-Fi gives the quickest
response.

## At an event

- One person plays at a time. Anyone else who scans joins a line, and the turn
  passes 12 seconds after a game ends, or after 30 idle seconds in a menu.
- If a phone locks or drops out, the game pauses and holds its place for 15
  seconds.
- Top five scores per game are kept in the big screen's browser. When you run
  the server yourself they are in `data/scores.json` instead: stop it and delete
  that file to reset them.

## Run it on your own computer

```
npm install
npm run share
```

Open http://localhost:3000. Everything then goes through `server.js`, not
PeerJS.

- `npm run share` makes a temporary public https link with cloudflared, so
  phones join without warnings, on Wi-Fi or mobile data. The link changes each
  time, and anyone who has it can join while it is running.
- `npm start` stays on your own Wi-Fi. Phones must be on the same network and
  will show a certificate warning once: choose Advanced, then Proceed (Android)
  or Show Details, then visit this website (iPhone).

Phones only share motion data with https pages, which is why one of these is
needed.

It also runs on any Node host that supports WebSockets, with
`NODE_ENV=production`. Set `PUBLIC_URL` if the address should be something else.

## Update the live site

Commit and push your changes, then run `npm run deploy`. It builds `dist/` and
puts it on the `gh-pages` branch, which GitHub Pages serves.

## Where things are

- `public/js/rooms.js`: rooms, line, scores. `rooms.js`: the same, saving scores
  to a file. `server.js`: web server, https, public link.
- `public/js/phone.js`: the controller page. `public/js/screen.js`: the big screen.
- `public/js/pose.js`: turns sensor readings into aim, tilt and swing.
- `public/js/link.js`: picks the connection. `net.js` goes through `server.js`;
  `link-direct.js` runs the room in the big screen's page.
- `public/js/parallax.js`: slides the layered pictures in `public/art/` as the
  phone tilts.
- `public/js/gear-list.js`: the swords, guns and planes on offer. `gear.js` loads
  the models in `public/models/` and sets how each is held.
- `public/js/fair.js`: the fairground behind the lobby, Blade and Range. `fx.js`: slashes,
  shock rings and flying bits. `games/jester.js`: the face in Blade's arena.
- `public/js/games/front.js`: everything in the Rings war zone. `land.js`: the
  shape of the islands, the course and the trenches.
- `public/js/games/`: one file per game. To add one, copy a file and list it in
  `GAMES` in `screen.js` and `public/js/rooms.js`, plus `PLAY`, `DRAG` and a
  card on the phone page.

`npm test` checks the motion maths, the line, the server, the static build and the speed rules.

The big screen times its own drawing. If a computer or TV can't keep up, it draws fewer pixels first, then
drops shadows and thins the crowd, and remembers that for a day (`public/js/quality.js`). If the graphics
card gives up, the page restarts itself in the lighter mode with the same room code.

The models and fonts are other people's work. Their licence notes are in
`public/models/LICENSE.txt` and `public/fonts/LICENSE.txt` and have to stay with
the files. The Cupido plane is for non-commercial use only.
