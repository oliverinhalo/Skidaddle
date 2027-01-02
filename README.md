# Skidaddle

**[Play now](https://skiddadle.jacobelilevy.workers.dev)** · **[Download for Android](https://github.com/oliverinhalo/Skidaddle/releases/latest/download/skiddadle.apk)** · [All downloads](https://github.com/oliverinhalo/Skidaddle/releases/latest)

Real-world hide and seek on a live map. One person starts a game and shares a five-letter code. Friends join from any phone, the host draws the zone, and the hunt is on.

![Home, a hunter's map, a runner's compass at night, talking to everyone, and results](docs/screens.png)

- **Runners** see the hunters live, and try to outlast the clock.
- **Hunters** get a frozen snapshot of every runner at each ping, and nothing in between.
- **The zone** is a circle, any shape you tap out, or a park: tap one and take its outline from the map. It keeps shrinking, and the map closes in with it until you move it yourself. The host sees how small it will get, drawn to size on the map. Stay outside too long and hunters see you live.
- **Where it ends** is a secret, unless the host picks the spot, such as the car park or the café. Then everyone sees it on the map, so nobody has an advantage.
- **Off limits**: tap a pond or a building inside the zone, or mark out a road, and nobody may go there. It is hatched on the map, as on an orienteering map, and being in it counts as being outside.
- **Catching**: the hunter taps the name of who they caught, or types the four digits on the runner's screen. Nobody can make a catch up, and nobody can deny one:
  - Side by side, the two phones settle it, and nobody is asked anything. In the apps, a runner's phone listens for the hunter's over Bluetooth.
  - Too far apart, and the server refuses it. The hunter then has to wait 30 seconds, so naming people is no way to find them.
  - Somewhere near each other, and the runner is asked. If they say no, or nothing, the host decides, and is shown how far apart the two phones were. The host never decides about themselves.
- **Power-ups**: ghost (skip a ping), decoy (fake one), scan (ping everyone now).
- **Supply drops** land in the zone during the game. The first player there gets a power-up, and the other side is told it has gone.
- **Buzzes and sounds** let you play without looking: one buzz when somebody is near (150 m), two when they are close (70 m), three when they are right there (30 m), and others for pings, the zone edge and catches. They are soft, and nothing buzzes just for being tapped. iPhones cannot buzz from a web page.
- **Out of the zone** is the one thing that is loud: a siren, long hard buzzes and a flashing screen, every six seconds until you are back in. It also works without signal. In the apps it comes with a message on top of whatever else is there, and on Android it lights up the screen and sounds as loud as the alarm clock, even in silent mode. **Sound off** and **Buzz off** in the game's menu quiet it too.
- **Can you hear it?** The lobby asks before a game starts. The apps look for themselves: if the phone is turned down or the game's sound is off, one press on Android puts that right, and an iPhone tells you to use the buttons on its side. A web page cannot find out, so it plays you a sound.
- **Voice** reads the hunt out loud, such as "Hunter, 70 metres, behind you". Turn it on in the menu, and use earphones if you are hiding. It works on iPhones too.
- **Hold to talk.** Hunters talk to hunters and runners to runners, live, like a walkie-talkie. A separate button reaches everyone: the host has it, and anyone else can ask the host for it.
- **Written out as well.** A few seconds later, what somebody said comes up as text for everyone who could hear it, and it stays in the messages. It is bigger on a phone with its sound or radio off or its volume down. In a pocket, a phone that plays no voices gets it as a notification, in the apps. The host can turn it off under **More rules**.
- **Messages** go to the same people as the two talk buttons, for when you have to keep quiet. **Team calls** send a ready-made one, and holding a finger on the map marks a spot for your side.
- **Compass** turns the map with you and points to the nearest player, the zone or an objective.
- **Outside the app**, the Android app shrinks to a small floating map when you leave it, and the game counts down on the lock screen. The iPhone app does the same on the lock screen and in the Dynamic Island.
- **Pocket screen** turns the phone black with just the clock and the nearest player, so nothing is pressed by accident.
- **Pause and help**: the host can pause everything. Anyone playing can hold **Hold if you need help** in the menu, which stops the game and shows everyone where they are.
- **Rounds**: play again with the same code and points add up: 3 for getting away, 1 for each catch, 1 for each objective and 2 more for catching the VIP. Random hunters are picked from whoever has hunted least.
- **Afterwards**, watch the whole game replay on a map that closes in with the zone, jump to the first catch or the closest shave, and share the chase as a 15-second video or a poster, with no streets or place names on it. The video is made on your phone and goes nowhere until you send it.
- **Accounts** are free, keep a name, email and password, and get one free game pass after email verification. Verify your email once when you sign up; later sign-ins use your email and password without another code. **Forgot password?** sends a six-digit code to your email so you can choose a new password, and signed-in players can change their password from **Accounts & scores**. Changing or resetting a password signs out your other devices. A £1 single-game pass lets you host one new game and is used when you start it; a £10 lifetime pass lets you host as many as you like. Joining games stays free. Paid passes use SumUp and may not be available until its merchant account verification and online-payment approval are complete. Replay saving is on by default; each player can opt out before a game starts. Opted-out players appear as Anonymous and their routes are excluded, while consenting signed-in players still receive the replay. Saved runs can be replayed or removed from **Accounts & scores**. **Delete account**, under **You**, removes everything straight away, also from the games other players saved.
- **Keep this game.** Somebody who played without an account can make one on the results screen, and the round they just played goes in it. That works until the next round ends, and for 6 hours at most.
- **Leaderboards** rank opted-in account runs by wins and points. Every round is a run, and one under 2 minutes is saved but does not count. **Admin** shows visits by source and device, completed game modes, verified account searches by name or email, and lets the administrator grant a free lifetime pass. It opens with the admin's password and a code from an authenticator app, which is set up there the first time with a code sent by email. It stays open for 12 hours on that device.
- **Back to the start**: when the game ends, an arrow and a distance lead you back to where you all set off.
- **What happened** is a log of the whole game, minute by minute: every catch, who set whom free, scans, ghosts, objectives, pauses, and who lost their signal. Tap a line to watch it on the map.
- **Past games**, on the first screen, keeps that log for your last 100 games, with the result, the zone and your own route. Play the route animation, scrub through what you did, or read the game log. It also adds up your games, catches and distance, tells you when you beat your own best, and shows who you play with most and which of you catches the other. It is all kept only on your phone, and you can remove one game or clear everything.
- **Undo.** A past game or a saved zone goes with one tap, and for seven seconds another tap brings it back.
- **On a computer**, Ctrl Z or ⌘Z takes back the last corner of a zone, Space plays and pauses the replay, and Escape goes back.

The host can change the game length, number of hunters (or leave it on automatic), ping interval, head start, number of shrinks, final size, penalties, who sees whom, and what happens to caught runners.

**Teams.** Tap **Make teams** in the lobby for two to six of them, dealt out evenly. People can switch, the host can move or shuffle them, and each team can pick its own name.

- One whole team hunts and the others run. The next round is another team's turn, or the host picks one.
- Runners see, hear and set free only their own team. Nobody changes sides when they are caught.
- Points count for the whole team, with 2 for the last team standing if nobody gets away. Once every team has hunted equally often, there is a winner.

**House rules.** Before the game the host can write down what you agreed, such as which rooms are in or where you meet. Everyone can read it in the lobby and in the menu, and so can whoever comes late.

**Referee.** Tap **Add a referee** in the lobby for a teacher, a leader or anyone who does not want to run. They can be the host or somebody else, and their own location stays off.

- A referee sees everyone live, whoever has strayed, lost signal or is low on battery first. Everyone is told so in the lobby, before the game starts.
- They talk to everyone, can pause the game, and decide when a hunter and a runner do not agree about a catch.
- Nobody sees them on the map, and they score no points.

**Indoors.** Tap **Indoors** in the lobby to play in a house, a school or a hall. There is no map and no zone, and no phone uses its location.

- **Found by ear.** Every hidden phone squeaks together now and then, and a ring on each screen counts down to the next one. **Hush** keeps your phone quiet once, and hunters have a **Squeak** that sets them all off.
- **A noise of your own.** Under **Your phone** in the lobby you can swap the squeak for a quack, a meow, a cuckoo, a ringing phone or a robot. Everyone sees whose is whose, so they can hear who it is.
- **Try every phone.** The host can hear all of them in turn before the game, and sees whose it is. A phone with its sound off says so in the list of players.
- **Hot and cold.** In the apps, with Bluetooth on, the screen says cold, warm or hot. Bluetooth feels how near somebody is, and not which way.
- **Hide and seek.** Caught runners join the hunters, or sit out.
- **Tag.** Whoever is tagged is it. The least time as it wins.
- **Freeze tag.** Caught means frozen, until a friend types the code on your phone.
- **Sardines.** One hides and everyone else looks. Whoever finds them squeezes in, and the last one looking loses.
- **Sides change.** If nobody is caught for five minutes, or as long as you set, a hunter and a runner change places. This works outdoors too, under **More rules**.
- A runner's screen is always dark, and while somebody hides, that noise is the only sound their phone makes.
- A browser that cannot draw a map can still play indoors.

Six options change the game outdoors:

- **Objectives.** Spots appear in the zone. A runner takes one by standing on it for 15 seconds. The runners win as soon as they have them all, and lose if the clock runs out first.
- **Compass only.** Hunters never see a runner on the map. Each ping gives them just the direction and rough distance to the nearest one.
- **Rescue.** Caught runners wait where they were caught. A friend sets one free by standing next to them for 10 seconds, and then nobody can catch them for 20. The hunters win once everyone is caught at the same time.
- **VIP.** One runner is the VIP. The runners know who and have to keep them safe, and the hunters win the moment they catch them. The hunters only know that there is one, and each catch tells them whether that was it.
- **Catch by staying close.** A hunter who stays right next to a runner for 5 seconds catches them, with nobody pressing anything. The runner is warned and can still get away. It is for open places, because it only goes by GPS when that is good.
- **Poor signal.** For woods, hills and crowds. There is longer to answer a catch, and time outside the zone waits while a phone cannot be reached. Nobody hides in a dead spot for nothing either: a runner who had no signal at a ping is pinged the moment they do. An objective or a rescue that was done without signal still counts. The host can also turn it on from the menu once the game is running, and is told when that would help.

**With little or no signal**, in every game:

- What you do is kept and sent as soon as it can be: messages, catches, marks, answers and calls for help. The screen says what is still waiting, and tells you if something came too late.
- A message that had to wait still pops up on everyone's phone, and says how long ago it was written.
- The game goes on by the clock on your phone, and shows where everyone was last seen and how long ago that was.
- Where no line stays open, everything goes back and forth in single short requests instead, which often still get through.
- Once you are back, you are told what you missed.
- A tap on **Start a game** never makes two. If the answer gets lost on the way, asking again finds the same game.
- If a call for help cannot go out, you can send where you are as a text message, which often gets through when nothing else does.

To try it alone, choose **Play against bots** and tap the map to walk.

## Run it on your computer

You need [Node.js 24](https://nodejs.org) or later.

```sh
npm install
npm run dev
```

Open http://localhost:5173. Talk is not written out here, because the speech model only runs at Cloudflare. Browsers only share location with `localhost` or `https` pages, so to test on real phones, put it online.

## Set it up once

After this, every change that reaches the `main` branch is tested, put online and shown to everyone by itself.

1. **Make a free [Cloudflare account](https://dash.cloudflare.com/sign-up).** Open **Workers & Pages** once, so Cloudflare gives you a `workers.dev` address.
2. **Make a token.** Go to [API Tokens](https://dash.cloudflare.com/profile/api-tokens), choose **Create Token**, then the **Edit Cloudflare Workers** template. Pick your account, choose **All zones**, create it and copy it.
3. **Give it to GitHub.** In this repository, open **Settings > Secrets and variables > Actions**, choose **New repository secret**, name it `CLOUDFLARE_API_TOKEN` and paste the token.
4. **Run it.** Open **Actions > Ship > Run workflow**. Your address is on the summary page when it finishes.

Optional GitHub Actions settings:

| Name | Kind | What it does |
|---|---|---|
| `ANDROID_KEY` | Secret | Signs the Android app, so that new versions install over old ones and join links open in the app. It is a base64 PKCS12 key with the alias and password `skiddadle`, and its SHA-256 fingerprint belongs in `public/.well-known/assetlinks.json` |
| `SERVER_URL` | Variable | Your own domain, such as `https://play.example.com`, once you have added it to the Worker in Cloudflare |

If your token can reach more than one Cloudflare account, also add the secret `CLOUDFLARE_ACCOUNT_ID`.

**Accounts and email codes** use [Resend](https://resend.com). Its free plan sends 100 emails a day, and every new account needs one, so choose a bigger plan before you expect a crowd. In Cloudflare, set the Worker secret with `npx wrangler secret put RESEND_API_KEY`; set `EMAIL_FROM` as a Worker variable to a sender address on a domain verified with Resend, such as `Skidaddle <play@example.com>`. The default Resend test sender only delivers to the address verified in that Resend account. In **Workers & Pages > skiddadle > Settings > Variables and Secrets**, add `ADMIN_EMAIL` as an encrypted Worker secret for the address that should receive payment alerts and weekly reports; it is also allowed to use the admin panel. Add `ADMIN_ACCOUNTS` as an encrypted Worker secret for any additional admin addresses, separated by commas. Do not set either as a Worker variable or commit the addresses: admin access reads these private runtime secrets, not an address list in `wrangler.jsonc`. On an existing deployment, deploy the updated config to remove the old plaintext variables, then add the secrets; until configured, admin access and reports are unavailable. There is no fallback admin address; without `ADMIN_EMAIL`, payment alerts and weekly reports are not sent. Each admin must create an account and verify their email before accessing the admin panel. Account records, saved replays, aggregate analytics, passes and payment records use the Worker’s durable SQLite storage; no separate database needs provisioning.

**A lost phone.** Whoever can no longer get the code for the admin panel adds `ADMIN_RESET` with any new word under **Variables and Secrets**. That forgets every admin's authenticator app once, and the panel asks to set up a new one.

**Backups.** Cloudflare keeps the history of the database, and its [point-in-time recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) goes back 30 days. To have one outside Cloudflare too, choose **Download a copy** at the end of the admin panel now and then. It holds accounts, payments, passes and saved runs, and no passwords. **Put a copy back** adds whatever is missing and changes nothing else, so it also fills a new, empty site. People it brings back choose a new password with **Forgot password?**. Keep the file somewhere safe and delete it after 30 days, as the privacy page promises.

**Paid hosting passes** use [SumUp Hosted Checkout](https://developer.sumup.com/online-payments/checkouts/hosted-checkout/). SumUp's standard UK online rate is 2.5% with no monthly fee or fixed per-payment fee: about 2.5p on a £1 game pass and 25p on a £10 lifetime pass ([current fees](https://help.sumup.com/en-GB/articles/4oI3qHHji2I2S9dyvRfec3-pricing-fees)). Customers enter card details on SumUp's hosted page; Skidaddle never handles card numbers. Before payments can go live:

1. Create and verify a SumUp merchant account at [sumup.com](https://www.sumup.com/en-gb/). SumUp must approve the account for online payments.
2. In the SumUp profile, open **Settings > For Developers > Toolkit > API Keys**, choose **Create**, and copy the new secret API key. The key is shown only once.
3. Find your **merchant code** in the SumUp Dashboard beside your business name (it starts with `MC`).
4. In Cloudflare, open **Workers & Pages > skiddadle > Settings > Variables and Secrets**. Add `SUMUP_API_KEY` as an encrypted secret, and `SUMUP_MERCHANT_CODE` as a text variable. Never put the API key in GitHub, source files, or a chat.
5. Redeploy the `main` branch from **GitHub > Actions > Ship > Run workflow**. The hosted checkout notifies the Worker on each payment; the Worker verifies the payment directly with SumUp before issuing a pass.

Accounts can still be created and games joined if payments are not configured. Hosting requires a verified account and a pass; new signups get one free game pass after email verification. Existing verified accounts receive that same one-time welcome pass on rollout. Local development explicitly enables unpaid hosting for its local Worker; the deployed Worker does not.

**Speech to text** needs no setup. It uses [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/), which every Cloudflare account has, with 10,000 free units a day. That is about 214 minutes of talk, for all your games together, and one game can use at most 40. When they run out, people still hear each other and only the text stops, until midnight UTC. On Cloudflare's paid plan it carries on, for about 3 cents an hour of talk.

## A second site

[skidaddle.app](https://skidaddle.app) is meant to run the same code on its own Cloudflare account, with its own games and accounts. Its settings are in `wrangler.skidaddle.jsonc`, and nothing on the main site reads them. Anyone can host there without an account, because nothing is sold.

It does not update by itself. With a Cloudflare token for that account in `CLOUDFLARE_API_TOKEN`:

```bash
node scripts/skidaddle.mjs --deploy
```

Its legal pages name whoever runs it, in place of the main site's address. That email address is the secret `CONTACT` of the Worker, set in Cloudflare under **Settings**, **Variables and secrets**. Until that is saved they say that the address is coming soon, and the command only goes ahead with `--without-contact` added. Without `--deploy` it only builds and checks.

## What updates by itself

| | How it updates |
|---|---|
| Website | Goes live a few minutes after a change reaches `main`. Open pages move to the new version when nobody is mid-game |
| Android and iPhone apps | They show the live website, so they change with it |
| The Android app itself | When its own code changes, such as a new icon or permission, it fetches the new version from **Releases** and puts it in place. It asks for permission once. On Android 12 and later it then does this quietly, after you put the app away and never during a game |
| The iPhone app itself | Apple does not let apps outside the App Store replace themselves, so install a new `.ipa` by hand when the app itself changes |
| Downloads | Every update adds a numbered version under **Releases**, with the Android and iPhone builds |

If a test fails, nothing is published and the old version stays up. A game in progress survives an update: players reconnect and carry on.

## Phone apps

The website works everywhere. The apps add three things: they keep sharing your location with the screen off, they show the game outside the app, and their phones can tell who is right next to whom when someone is caught. In a browser, sharing stops when the phone locks.

**Getting in.** Point a camera at the code on the host's screen, tap a link, or use **Scan it instead** under **Join a game**, which works in the app too. Links open in the Android app, once Android has checked with the website that they belong together. Many cameras and chat apps skip that and use their own browser. The page then shows **Open in the app** at the top, and does the same on an iPhone. If links keep opening a browser, the Android app's first screen offers the setting that changes it.

**Staying awake.** The screen stays on from the lobby until the game is over, on the website and in the apps, and if the phone lets go of it the game takes hold again. Nothing can stop the power button. If you press it, the Android app keeps the phone running and shows the game on top of the lock screen when you press it again. If a browser refuses to keep the screen on, the game tells you. **Pocket screen** is black, so it hardly uses the battery.

**Low batteries.** Under 20% a phone says so: everyone sees it in the lobby, and the start bar names whoever should charge first. During the game only their own side sees it. Safari does not tell a website how full the battery is, so on an iPhone this needs the app.

**In your pocket.** To save battery, Android stops apps it thinks nobody is using. So once your location is on, the Android app asks to be allowed to run in the background. Say no and the game still works, and **Background use** in the lobby and the game's menu brings the question back. If background use is turned off altogether, the lobby shows the host whose phone it is. iPhones ask by themselves, together with the location.

**Android.** Open the website on the phone and tap **Open or get the Android app**. If Skidaddle is installed, it opens; otherwise the latest app downloads. You can also send friends the file from **Releases**. Android asks before it installs an app from outside the Play Store. Google Play does not allow apps that update themselves, so take out the updater in `ShellPlugin.java` and the `REQUEST_INSTALL_PACKAGES` permission before ever putting it there. It is strict about `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` too.

**iPhone.** Use Safari, then **Share > Add to Home Screen**. Each release also has `skiddadle-iphone-unsigned.ipa`. Apple only lets it install once it is signed with an Apple account, which tools such as Sideloadly or AltStore can do. A hunter's iPhone can only be heard over Bluetooth while the app is open on it. A runner's goes on listening when it is locked. To build and sign it yourself, on a Mac with Xcode:

```sh
SERVER_URL=https://skiddadle.your-name.workers.dev npm run ios
```

Use `npm run android` the same way for Android Studio.

## How it fits together

| | |
|---|---|
| `src/shared` | Rules, geometry and message types used by both sides |
| `src/shared/vars.ts` | Shared names, prices, legal links and analytics IDs. Edit prices and repeated wording here |
| `public/legal.css` | Shared styling for the plain-HTML terms, privacy and refunds pages |
| `src/server/game.ts` | The whole game as plain code, with no networking. `canSeeLive` and `canSeePings` decide who sees whom |
| `src/server/index.ts` | The Cloudflare Worker, with one Durable Object per game code |
| `src/server/scribe.ts` | Turns what people say into text, with Cloudflare's speech model |
| `src/client` | The website and apps: React, with MapLibre for the map |
| `android`, `ios` | Capacitor shells that open the live website |
| `.github/workflows/ship.yml` | Tests, deploys, checks the live site, then publishes the downloads |
| `.github/workflows/apps.yml` | Builds the Android and iPhone apps, and plays a round in the Android one on a real Android before a change to it is merged |

```sh
npm test            # rules, geometry, and a real server that gets killed mid-game
# One of the tests plays random games. To play 2000 others: GAMES=2000 FROM=1000 npx vitest run test/random.test.ts
npm run typecheck
npm run build && npm run e2e   # whole games in real browsers
```

## Privacy

- Locations are sent only while a game is running.
- The server never sends hunters a runner's live position, unless that runner has stayed outside the zone past the time allowed, or has asked for help. It is not hidden in the app: it is not there.
- A referee, if the host has named one, is the only one who sees everyone live. All who join can read who that is before the game starts.
- Bluetooth is only for the apps, only during a game, and only if you allow it. Hunters' phones send out a number that is new in every round and says nothing about who they are. Runners' phones only listen, so nobody can find a runner this way, and only the runner's own phone can say that a hunter was right beside it.
- If a runner says they were not caught, whoever decides is told about how far apart the two phones were, and nobody else is.
- The sound of what you say goes straight to the players it is for and is never stored. The microphone is only on while you hold the button.
- Your server also sends that sound to a speech model at Cloudflare, [Whisper](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/), which turns it into text, unless the host has turned that off. It holds a few seconds at a time in memory for that, then lets them go. The names of who is playing go with it, so that the model knows how to write them. The text is kept with the game, as messages are, so that somebody who reconnects can read it.
- The camera is only on while you scan a code. The phone reads the code itself, and no picture leaves it.
- Nobody can hear or read the other side. The server decides who gets what, and asks again for every bit of sound. The text goes to the people who could hear it, and nobody else.
- Live game data is deleted 6 hours after it ends, or after 24 hours unused. An account replay is retained until its owner removes it.
- **Past games** stay on the phone of whoever played, and nowhere else: who won, what happened when, and that person's own route. Nobody else's route is kept.
- **Same as last time** and **Your zones** keep the host's last game, and the last 8 zones they played in, on their own phone. A zone goes to your server only when the host picks it.
- For places with no signal, a phone keeps what it has drawn of the zone's map for a week, offers to save the rest of a large one, and the game as it last showed it until the game is over.
- It also keeps where you went while there was no signal, even if the page is closed, and sends it once the signal is back. That fills the gap in the replay and in your distance. Nobody is caught or shown to hunters by it afterwards. In a game on **Poor signal**, standing at an objective or beside a caught friend also counts afterwards.
- Whatever you did that has not been sent yet waits on your phone for up to ten minutes, also if the page is closed.
- Account access uses email, a password hash and a short-lived email code once at signup to verify the address; subsequent sign-ins use the password and do not send another code. A forgotten-password reset emails another short-lived six-digit code and replies the same way whether or not the email has an account, so it cannot be used to look up accounts. The server stores no plaintext password or email-code value. Analytics are daily aggregate page counts by referral domain and broad device category; IP addresses and user-agent strings are not retained.
- Replay saving defaults on for non-bot players and can be turned off by each player before the game starts. A finished replay is saved to accounts of signed-in players who opted in; opted-out players are labeled Anonymous and their routes are removed. Archived copies omit transient live positions and are capped at 300 route points per player. Guest players can opt in too, but need an account to receive a cloud copy.
- There are no adverts or cross-site tracking. Map tiles come from [OpenFreeMap](https://openfreemap.org), using OpenStreetMap data. If the host searches for a place, your server looks it up with [Photon](https://photon.komoot.io) or [Nominatim](https://nominatim.org), sending only the words typed and the map position rounded to about 10 km.

Someone who only has the code sees no positions, pings or routes. They need to have been in the game from the start, or be given a side by the host.
