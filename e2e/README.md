# End-to-end tests

The site's production build in Chrome, playing the daily challenge against the real Go service
(`../server`) and signing in to the local Supabase: no mocks between the browser and the database.

```bash
npx supabase start   # once; needs Docker
npm run test:e2e     # builds the site and starts both servers (needs Go and Chrome)
```

- `../playwright.config.ts` starts the servers on ports of their own (3100 and 8788), so a dev server
  can stay up. The service connects as the `daily_server` role, so its grants are tested too.
- `daily.e2e.ts` learns each day's answer from the service, by giving up as an anonymous player.
- `account.e2e.ts` signs in on the profile with the code emailed to the local mail server, and ends
  sessions from other tabs and devices. It also follows the progress and the nickname between devices.
- Asking for a code runs the real Cloudflare Turnstile with its public test keys, so the tests that do it (in
  `account.e2e.ts` and `csp.e2e.ts`) need `challenges.cloudflare.com`. A local Supabase started before its captcha was
  turned on needs a restart.
- `profile.e2e.ts` reaches the profile from the header and the lobby and chooses a nickname.
- `lobby.e2e.ts` checks that the climb of the day can be started from the first screen, on phones upright and on their side
  and on computers, and the cards of the modes from phones to desktops: the button on one line, the drawing in its place, and
  the balloon of Hot or Cold adding no room under the description nor reaching the button, and
  neither of the two cards side by side with much more room over its button than the other.
- `atlas.e2e.ts` plays the atlas on phones: the actions, "I don't know" and what follows an answer stay clear of the
  floating menu, with the country to find in view.
- `groups.e2e.ts` creates a group, follows its invite as another player and compares the ranking on both
  sides, before and after each one finishes the challenge. It also checks the page from phones to desktops,
  a server out of reach, an account changed in another tab, what the daily says about the ranking before the
  first guess and how that notice gives way to the phone keyboard.
- `daily-phone.e2e.ts` guesses in both daily modes with the phone keyboard up, typing key by key: the page stays still, the
  suggestions open under the field and the field keeps the focus. On a phone on its side, from the
  smallest to a wide one, the picture stands beside the whole field, with the keyboard up too, the cold to hot scale stays under
  the globe after a guess, and the picture stays beside the end of the round.
- `practice.e2e.ts` plays practice on a phone with the keyboard up: every step fits the screen, the field keeps the focus and
  the unlock notice waits for the end. On a wide phone on its side, the page rests after a miss.
- `path.e2e.ts` plays the free climb of The Climb from the first question to the end, with a reload on the way, checks its three screens on
  phones and follows its two former addresses. Without a graphics card the game draws no 3D, so most tests see the drawn globe; one
  has the scene open anyway, in Chrome. Beside the drawn scale, the balloon on the ground stays off the question, from phones to desktops,
  and climbs from the height it had before the next question comes, which a wrong answer or a screen that changes size don't hold back.
  It stays in view above the phone keyboard too, and on phones of every height a wrong answer fits the screen with the way on, whatever the country,
  in both languages. On a phone on its side, every question fits the screen with its field before the keyboard is up, and then shares with the balloon what the keyboard leaves. A note over the scale says there is no 3D.
- `path-peaks.e2e.ts` follows the free climb past the peaks: in 3D, in Chrome, the balloon slows down beside each one, its sign turns
  green there and on Everest it lands before the end; beside the drawn scale, it stops at each name as that turns green. Two peaks in a row
  both stay in the news for as long as they take to read, once each, also with less motion or when the 3D gives up halfway.
- `path-daily.e2e.ts` plays the climb of the day, on a date of its own: once a day with a reload on the way, shared with no
  country name, into the next day and past midnight, in two tabs, also of different versions, and beside a free climb. The title of a week in a row is
  told once, a climb gives XP and colours its countries in the atlas, a month of older climbs is told in a single notice, and the challenges of the day lead to each other. A climb left on a kept page gives way to the new day's. It also checks its first and last screens on phones,
  on their side with the longest notice of a new level and titles too, which counts as seen there without a scroll,
  and that the rules leave room to the drawn scale on a low computer screen.
- `path-account.e2e.ts` plays the climb of the day signed in, on today's date: from one device to another, on two at once, with
  the server out of reach, with the last answer left for the next page to send, on a page older than the service, begun signed out, in the ranking of a group, for a title told
  once on each device and with the account erased halfway.
- `free-play.e2e.ts` plays free rounds on phones: the field is on the first screen, the unlock notice covers nothing and does
  not come back once seen, and the next country starts at the stage. Another account signing in starts it over.
  On a phone on its side, the stage stays beside the field and the end of the round.
  Once over, a long list of guesses folds to three. In overtime, the hints read in full above the field, the hint and giving up stay above the phone keyboard, and a double tap never costs more than one move.
- `theme.e2e.ts` checks that the browser's bar takes the colour of the theme chosen in the game, else the system's.
- Each signed-in test creates a player (`player.ts`) and erases it at the end. Its sessions come from sign-in links made
  with the admin key, which need neither the captcha nor an email.
- The run leaves `.next` built for these addresses: run `npm run build` again before `npm start`.
- `csp.e2e.ts` opens every page under the Content-Security-Policy (`../src/lib/csp.ts`) and checks that
  requests, images and forms cannot reach any other address.
- CI also runs `csp.e2e.ts` in Firefox and WebKit, and the phone tests (`PHONE_TESTS` in `../playwright.config.ts`) in
  WebKit; to do it here, `npx playwright install firefox webkit` and set `E2E_ALL_BROWSERS=1`. WebKit is Safari's engine,
  not Safari: its bars, its keyboard over the page and the iPhone's fonts are not reproduced.
