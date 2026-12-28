# GUESS WHO? Arcade Online

The arcade Guess Who? for two players on two computers, anywhere. One player creates a room and sends a link; the other opens it.

- **Frontend:** the same HTML, CSS and JavaScript as the offline game, hosted on **Vercel** (free).
- **Backend:** **Supabase** (free): database, Row Level Security, Realtime and anonymous guest sign-in.
- **No build step, no Node.js, no terminal.** Everything below is done in a web browser.

---

## How the security works

| | Where it lives | Who can get it |
|---|---|---|
| Secret characters | `player_private_state` table | Only its owner, and only by pressing REVEAL. Both are revealed after the match ends. |
| Eliminated cards | `player_private_state` table | Only its owner. The opponent is not even told that a board changed. |
| Board order, turn, round, questions, answers, result | public tables | The two room members |

- Browsers cannot write to any table. Every action (ask, answer, guess, ready, eliminate) is a `gw_*` database function that checks the player's sign-in token, room membership, whose turn it is and the match phase. Editing the page's JavaScript cannot change the turn or another player's data.
- Guesses are checked on the server against the opponent's secret.
- Live updates go over a **private** Realtime channel that only the two members may join, and they carry only a version number. Each browser then asks the server for its own view.
- No service-role or secret key is used anywhere. The browser only gets the public publishable key, and `api/config.js` refuses to hand out a secret key by mistake.

---

## Setup (about 15 minutes, once)

### 1. Supabase: database and security

1. Create a free account at **supabase.com** and click **New project**. Pick a region near you and save the database password somewhere safe (the game does not need it).
2. Open **SQL Editor**, click **New query**, paste the whole of `supabase/migrations/20261227000000_guess_who_online.sql` and click **Run**. It should say *Success*.
   Then do the same with `supabase/migrations/20261228000000_character_editor.sql`. Always run them in this order; if you ever re-run the first one, run the second one again after it.
3. **Authentication > Sign In / Providers**: turn on **Allow anonymous sign-ins** and save. (Players join as guests: no email or password.)
4. **Realtime > Settings**: turn **off** "Allow public access", so only private, authorised channels work. Save.
5. **Project Settings > API Keys** (or **API**): copy two things:
   - the **Project URL** (`https://xxxx.supabase.co`)
   - the **publishable key** (`sb_publishable_...`) or, on older projects, the **anon public** key.

   Do **not** copy the secret / service_role key. Nothing in this game needs it.

6. **Create your editor code**: in the SQL Editor run

   ```sql
   select gw_private.new_editor_code();
   ```

   It shows a code like `K7Q3P-XNK8M-2RW9D`. Type it in the game's **CHARACTER EDITOR > UNLOCK EDITING**. Running it again makes a new code and the old one stops working (people who already unlocked keep their access).

### 2. Photos

The easiest way is the **CHARACTER EDITOR** once the site is online: open a character, **UPLOAD PHOTO**, adjust, **SAVE CHANGES**. Photos are stored in Supabase Storage and both players see them.

Photos already in a browser's Photo Booth can be sent up in one go with **UPLOAD PHOTO BOOTH PHOTOS** in the editor. (Photo Booth photos from the offline game live in that game's browser storage: export them there with **SAVE PHOTO PACK**, then import the file in the online Photo Booth.)

Anyone with the link to a photo can view it, so only use pictures you're happy to put on a public page.

### 3. GitHub: hold the files

1. Create a free account at **github.com**, click **New repository**, name it `guess-who-arcade`, choose **Private**, and create it.
2. Click **uploading an existing file**, drag **everything inside this folder** onto the page and click **Commit changes**.
   On a Mac, press Cmd+Shift+. in Finder to see the hidden files (`.vercelignore`, `.gitignore`, `.env.example`) so they get uploaded too.

### 4. Vercel: put it online

1. Create a free account at **vercel.com** (sign in with GitHub).
2. **Add New > Project**, import `guess-who-arcade`. Framework preset: **Other**. Leave build settings empty.
3. Open **Environment Variables** and add:
   - `SUPABASE_URL` = your Project URL
   - `SUPABASE_PUBLISHABLE_KEY` = your publishable (or anon) key
4. Click **Deploy**. You get an address like `https://guess-who-arcade.vercel.app`.

If you change the environment variables later, redeploy (Deployments > ... > Redeploy).

---

## Playing

1. **Cristian:** open the site, type your name, press **CREATE GAME**, then **COPY INVITATION LINK** and send it to Paige.
2. **Paige:** open the link, type your name, press **JOIN GAME**.
3. Both press **I'M READY**.
4. Each player presses **REVEAL MY CHARACTER** on their own screen, memorises it, then **HIDE & CONTINUE**.
5. VS screen, countdown, and a random player starts.
6. On your turn, type or pick a YES/NO question and press **ASK**. Your opponent answers YES or NO, and then it's their turn. Cross characters out any time: only you see your board.
7. Instead of asking, you can **MAKE YOUR GUESS**. Right wins, wrong loses.
8. **REMATCH** when both agree: new board order and new secret characters, same room.

### If someone drops out

- Refreshing or reopening the page puts you back in the same match with the same character, board, questions and turn. **RESUME ROOM** on the main menu does the same.
- The other player sees **CONNECTED / RECONNECTING / DISCONNECTED**, and a banner while you're gone.
- After 5 minutes without any sign of the opponent, the remaining player may **CLAIM THE WIN**. Until then, nothing is lost.
- **LEAVE ROOM** during a match counts as a loss and closes the room. **MAIN MENU** keeps your seat.

**SAME-SCREEN MODE** on the main menu is still the original pass-the-controls game for one computer.

---

## Character editor

Main menu > **CHARACTER EDITOR**. Everyone can look; only editors can change anything.

- **Who can edit:** whoever types the editor code becomes an **owner**. An owner can give edit access to the other player of a room they share (**EDITOR ACCESS**), and take it away again. The server checks this on every change.
- **Edit:** click a character. Every field can change except the internal ID, so renaming never breaks matches or history. Age is worked out from the date of birth; historical figures also get a date of death.
- **Questions follow the data:** the suggested questions and the info panel use these fields. Change a country from USA to UK and "Is your character American?" changes with it. Unknown values (for example hair colour "Unknown") never count as yes or no. New professions and countries get their own question ideas.
- **Add / remove:** **+ ADD NEW CHARACTER**. **REMOVE FROM ROSTER** only deactivates (bring them back any time); at least 2 must stay active.
- **RESET TO DEFAULT** puts one of the original 30 back to how it started. **CHANGE HISTORY** lists every change: who, what, when.
- **Running matches are never affected.** Each match keeps a copy of the roster from when it started. Changes apply to the next match.
- If two editors change the same character at once, the second save is refused (and their edits stay on screen) instead of silently overwriting.

`assets/roster-default.js` is only the starting data used to fill the database once, and the fallback without a server. After setup, the database is the source of truth.

## Limitations

- **Guest identity is tied to the browser.** If a player clears site data or switches browser or device, they can't get back into that room. Create a new room.
- **Answers are on trust.** The server can't know whether "Is your character a woman?" deserved YES.
- **Invitations expire after 24 hours** if nobody has joined.
- **Free Supabase projects can be paused** after a period of no use. Reopen it from the Supabase dashboard.
- **Old photos stay in Storage.** Replacing a photo uploads a new file (so old matches keep theirs); old files are not deleted. They are small.
- The board shows 6 columns; with many more than 30 active characters the cards get smaller or the board scrolls.
- Supabase recommends CAPTCHA for anonymous sign-ins on public sites. For a private two-person game it is optional. Each guest can create at most 20 rooms an hour.

---

## Files

```
index.html              page (all paths absolute, served from the site root)
styles.css              arcade design + online screens
script.js               the game: same-screen mode and the online client
config.js               optional manual settings for non-Vercel hosting (leave empty on Vercel)
api/config.js           Vercel function: gives the browser the URL + publishable key from env vars
vercel.json             /room/CODE links, security headers (CSP etc.)
.env.example            the two environment variables
.vercelignore           keeps supabase/ and docs out of the public site
supabase/migrations/    the database: 1) rooms and matches, 2) character editor (run both, in order)
assets/roster-default.js  starting roster: seeds the database once
assets/vendor/          supabase-js 2.121.0 (MIT), served locally
assets/images, music, sounds, fonts   unchanged from the offline game
```

## What changed from the offline version

- Kept: design, all 30 characters and their data, photos, Photo Booth, music, sound effects, volume settings, question categories, character info panel, FINAL TWO / ONE SUSPECT LEFT, achievements, Hall of Fame.
- New: create/join rooms, lobby, per-player private setup, server-run turns with ASK → ANSWER, server-checked guesses, live sync, presence, reconnection, rematch in the same room, room history on the server.
- Moved to the server: secret assignment, board shuffle (same gender-mixing rules), first player, turn order, round counting, guess checking.
- Kept in each browser: audio and visual settings, Photo Booth photos, Hall of Fame and achievements.
