# Skiddadle redesign: working brief

Status: approved by the owner. This is the working brief for the redesign on this branch.

## The idea

**The ring is the game.** Skiddadle already has one image nobody else has: a magenta ring closing on a colourful map, with squares hunting discs. Everything bold goes there. Everything else gets quiet, rounded, native-feeling and fast.

The ring appears only where it means "the zone" or "time closing in":
1. Home: the ring round the self-playing city.
2. Start or join: the ring opens out and becomes the lobby map's zone.
3. Game start: it closes on you, then your role fills the screen.
4. In game: the zone itself, and the next-ping countdown drawn as a closing ring.
5. Results: the last ring, with the finish inside it.

Nowhere else. No ring spinners, no ring decorations.

## Decisions, with the reason

| Topic | Decision | Why |
|---|---|---|
| Runner colour | Stay ink: black by day, white at night | Measured against every map surface. Worst case 6.95:1 day and 9.44:1 night. The best blue managed 2.14:1 and 3.47:1, and Team 1 is already blue (`--team-0 #1d6bff`) |
| Hunter colour | Keep `#ff5a1f`, dark text on it | White on it is 3.12:1 (fails), `#111` is 6.06:1 |
| Hunter markers | Add a thin dark line outside the white rim | Orange is 1.15:1 on buildings and 1.59:1 on water by day, so the edge has to do the work |
| Hunter and runner | Square and disc, always, with a name or word beside it | Must not depend on colour |
| Magenta | The zone, and being outside it. Nothing else | It currently also marks "talk to everyone", catch confirmation and leave-game. Those move to neutral or red |
| Red | Destructive only (leave, end, delete) | One meaning per colour |
| Yellow `#ffd23f` | Supply drops and "ready" | |
| Main button outside a game | Orange, one per screen | Today Home has two equally loud ones |
| Type | System font for all reading and controls. Archivo only for the wordmark, big live numbers, role reveal and verdict | Apple's own branding advice, no new download, and the stretching distance numbers are a real feature |
| Weights | System 400/600. Archivo heavy only for figures | |
| Sizes | 13, 15, 17, 20, 28, 34, plus figures 40 and 56. In rem | |
| Text case | Sentence case | Existing voice is good. The two skills disagree here |
| Corners | Sheet 28, card 18, control 14, and inner = outer minus padding | Concentric |
| Capsules | Only for controls floating over the map | The brief bans pill overuse, the Apple skill likes capsules. This is the line between them |
| Glass | A nearly solid material, without blur, for the buttons that float over the map. Never scoreboard, distances, alarms, cards | The map moves all the time, and blurring it again for every picture costs battery |
| Icons | Redraw the existing set in place: round caps and joins, one stroke | Same names, no dependency |
| Night | Raised surfaces get lighter, not inverted. Theme gets Automatic, Day, Night | Automatic can't be got back today |
| Springs | CSS `linear()` where supported, plain curve otherwise | iPhone app supports iOS 16, `linear()` needs Safari 17.2 and `@starting-style` needs 17.5 |

## In game (most important)

Layers, back to front: full-screen map; scoreboard; map buttons; bottom card; alarm.

```
 [island]
 +------------------------------------+
 | [sq] 9:54            (ring) 0:24 = |   solid, floating, 12px inset
 | Hunter, 2 left       next ping     |
 +------------------------------------+
              MAP, edge to edge
                                  +---+
                                  | z |   one group of 4:
                                  | o |   whole zone, view,
                                  | c |   compass, pocket
                                  | p |
                                  +---+
 +------------------------------------+
 |  ^ 114 m  Cat        Zone edge 40 m|   solid, two heights
 | [mic]  [scan 2]  [  Catch a runner ]|
 +------------------------------------+
```

- The whole zone is one tap away and not hidden behind the view button: "where is the edge, and where will it go" is asked all through a game, often while running.
- Small height: the one most urgent fact, and every action. Large height: all targets, objectives, drop, marks, messages.
- Order for the one line: rescue in reach, live or close opponent, supply drop about to expire, objective, last ping.
- **Actions, talk and alarms are never hidden by the card's height.** Collapsing may only hide detail.
- Card height changes only by hand. It never moves by itself under a thumb.
- Alarm (outside, off limits, being grabbed) grows out of the scoreboard, full width, solid magenta, with arrow and seconds.
- Map area target: two thirds of a 390x844 screen with the card small. Measured, not guessed.
- Live position: solid mark with name. Old ping: hollow, fading, with its age when it missed a turn. Never glide between pings, never predict.
- Draw only what the server already sent this player. No new data requests from the server.

## Screen by screen

- **Home, phone:** city and ring fill the screen. Wordmark and one line. One orange "Start a game", a quieter "Join a game". Practice, past games, account, help as a small quiet row. Three short captions follow the demo as it plays (scatter, ping, closing zone), so the picture teaches the game.
- **Home, desktop:** people can't play on a laptop, so it explains and hands over: words left, live city right, QR code to open it on a phone (existing QrCode).
- **Join:** code entry as five large cells over one real input, correct keyboard, paste, checks as soon as the code is complete, error under the cells, name remembered.
- **Start:** name, then straight on. If sign-in is needed, say why first, carry the name through, and finish making the game afterwards.
- **Lobby:** code and share, zone map, players in two sides, then rules summary. Sound and replay move down. Arrivals drop in as their own marker. Start button always says what is missing.
- **Zone editor:** same logic, bigger handles, tools in one floating group, live size beside the shape.
- **Rules:** a few presets first if the current settings support it, detail behind "More rules". No rule or default changes.
- **Role reveal:** ring closes, role fills the screen, tap skips. Same length or shorter than today's 4.2 s.
- **Power-ups:** each has its own shape and its own activation (Ghost fades your mark, Decoy splits it, Scan sweeps). Under half a second, never delays the message to the server.
- **Results:** verdict, your own story in one line, replay in the ring, share, play again. Table after.
- **Account:** split into Profile, Passes, Runs, Leaderboard, and Admin for admins only.
- **Payment check:** finite, with a clear end state and a retry. Clean the address afterwards.
- **Legal pages, share previews, empty, offline, no-map and update screens:** same system.
- **iPhone Live Activity and Android notification:** colours already match. Adjust only if needed, native build required.

## Rules while building

- Server, protocol, game rules, GPS, Bluetooth, audio, buzz patterns: untouched. Buzz patterns are a learned language.
- No new runtime dependencies. CSS plus JS growth under 15 kB gzipped.
- In-game: no endless animation except real alarms. At most one blurred layer over the map. If it costs frames, it goes solid.
- Every sheet can be dragged, and also closed by button, Esc and Back.
- Keep names, roles and hooks that tests use. Change a test only when the design deliberately changed that thing, and never weaken one.
- Small commits, one step each. Typecheck, unit tests, build and browser scenarios after each step.
- No merge, no deploy, no pull request without being asked.

## Order

0. Allow the map server so the map can be seen here. Save "before" screenshots of every screen.
1. Tokens, type, icons, shared controls, sheet with drag.
2. Live game, first because everything else has to match it.
3. Home, join, start, sign-in hand-over, payment and cookie fixes.
4. Lobby, zone editor, rules, role reveal.
5. Results, share, replays, compass, pocket, messages, rescue, catching.
6. Account, legal, empty and error states, desktop.
7. Five review passes from the owner's brief.

## Review sizes

320x568, 375x812, 390x844, 393x852, 430x932, 768x1024, 1440x900, 1920x1080. Plus 844x390 and 1024x768 landscape, 200% text, day and night, reduced motion, high contrast, 20-letter names, 50 players, 6 teams.

## Can't be tested here

Safari (only Chromium is installed), a real iPhone, a real Android phone, real GPS, Bluetooth, buzz, sunlight, battery, real payments and emails.
