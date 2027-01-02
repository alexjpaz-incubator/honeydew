# Honeydew

Things to get and tasks to do, each with an optional place.

## What's in it

- **Items**: a photo card for each. **Get more** puts it on the list you used last and opens a sheet to change the list or pick the place; both are optional. The card then shows them in one line, which opens the sheet again. Tap **On the list** to take it off, which can be undone.
- **Lists**: what to get, under lists you name, such as "Today". A list can have a place, which items put on it get. Filter by place or tag; items without a place show for every place. **Got it** crosses an item out and leaves it at the end of its list, where the round arrow (**Get more**) opens it again. Tap an item on a list (three dots) to move it to another list, change its place, take it off or edit it. If you are looking at one place and another still needs it, it stays for the other. Deleting a list moves what is still needed to the first one left.
- **Tags**: for items and lists, such as "Pets". Each can have several, and a tag exists while something has it. Tap one to see only what has it; **Edit** then renames or removes it.
- **Search**: finds items and lists by name or tag. A list that matches shows everything on it.
- **Place icons**: each place has an icon, one of 22 house and building shapes in one of 9 colors, chosen by the owner under Settings > This Honeydew. Until one is chosen a place is a house in a color of its own. The icon shows on rows, place chips, the dashboard and the Android reminders (`src/places.js`, `public/places.js`, `Places.java`; icons from Material Design Icons by Pictogrammers, Apache 2.0).
- **Google Tasks and Calendar** (`src/google.js`, Settings > Google Tasks): a person connects their own Google account, and the tasks of this Honeydew and a list called Honeydew in their Google Tasks stay the same, both ways: names, days and ticks. A task that waits for its day (an appointment, or a repeating task that was done) is open at Google with that day, so it shows in Google Calendar. Events in their main calendar that look like medical or dental appointments are offered on the Health page, and one that was taken follows its event's day. Google can't tell the Worker about changes, so a sync runs when tasks are read (at most once a minute) and right after a change here. A task is deleted in Honeydew; deleted at Google, it comes back. The app's OAuth client ID and secret are typed in once by the owner and kept in D1 (`settings`), so there is nothing to deploy. To make them: in the Google Cloud console create a project, enable the Google Tasks API and the Google Calendar API, set up the Google Auth Platform with audience External and press Publish app (in Testing, Google ends every sign-in after seven days), then create a client of type Web application whose redirect URI is `https://<the app's address>/api/google/callback`.
- **Dashboard calendar**: the dashboard (the melon) has a month grid with a dot on each day that has a task waiting for it or due (red for the Health page's). Tapping a day lists what is on it; the arrows change month and the month's name goes back to today (`public/home.js`).
- **Nicknames**: on Settings > People, the pencil next to someone sets what you call them. Only you see it, wherever their name shows for you: who did a task, the scores, who a nudge reached, and the notifications they send you (`nicknames` table, `src/names.js`).
- **Activity**: the bell opens a log of who added, ticked off, did or nudged what, with every notification that was sent (`activity` table, `src/activity.js`, `public/activity.js`). A dot shows while there is something new from someone else.
- **Calendar page** (`#calendar`, `public/calendar.js`): appointments found in Google Calendar are added, removed or left out here, not on the Health page.
- **Emoji at Google**: Google can't show a badge, so a task's title there starts with the emoji that matches it (`src/emoji.js`). It is taken off again when a title comes back, so it never becomes part of the name.
- **Cars and haircuts**: the Health page also has a Cars section, with any number of cars and appointments for each (`cars` table, `src/cars.js`, `tasks.car_id`), and a Haircuts section. An appointment repeats only if Repeats is set; a one-off that was done stays, with its date. Events in Google Calendar that look like either are offered on the Calendar page.
- **Health**: a page for refills and appointments, medical and dental (the first-aid icon at the top). A refill comes round every 30 or 90 days, switched with one tap, and its next day can be moved; marking it **Refilled** sets the next one. An appointment has a day. Each is a task with an area (`public/health.js`), so on its day it shows on the Tasks page, the widget and the daily reminder. Any task can be given a day to come up on, and repeat every so many days, weeks or calendar months (`repeat_days` or `repeat_months`), so an appointment can come round every 3 months.
- **Dashboard**: tap the melon for an overview: how much is left to get and to do, what was done today, each place and list, what has waited longest, and which tasks come next or come back (`public/home.js`). Every line leads to its page.
- **Gestures**: a row on Lists has no buttons. Tap or hold it for a menu of everything that can be done with it (got it, edit, move, nudge, take off the list, select), and swipe it left or right for the two you use most. On Tasks, hold a row for its menu. What a swipe and a hold do is chosen in Settings, under Gestures, and stays on that device (`public/gestures.js`). The action shows behind the row while you swipe. A swipe that starts outside a row still changes tabs.
- **Select several**: hold an item, or tap **Select**, then put them on a list, move them, mark them as got, tag them or delete them.
- **Add item**: take or choose a photo. Saving closes the form at once and the photo is sent while you go on; a found photo shows its small version until the real one is saved. Workers AI suggests a name, which you can change. Tap a photo later to change or delete it. **Find a photo** searches [Wikimedia Commons](https://commons.wikimedia.org) and [Open Food Facts](https://world.openfoodfacts.org) instead, and the item then says where its photo came from.
- **Several photos**: take photos one after another, or choose them, and Honeydew matches each with your items. A photo can show several things. Check the matches, untick what to leave out or tap **Change**, then put them all on a list, mark them as got, tag them, or just add the new ones. Nothing is saved before that.
- **Tasks**: things that need doing. Tap the circle when one is done, which can be undone, or the name to change it, set a place or delete it. A task can have a **badge**, one of about 200 icons in groups such as Health, Home, Animals and Money and work, found by typing a word and shown beside its name (`src/badges.js`, with their words in `public/badges.js`; they are Material Icons and, for the animals and the stethoscope, Material Design Icons from Pictogrammers, both Apache 2.0).
- **People**: each household has its own Honeydew (a *space*), with its own items, lists, tasks and places. The owner invites others in Settings (top right), under People, with a link to send them, to share this one or to get an empty one of their own. Someone in several switches between them there. A bell beside each open item and task nudges the others about it, and they are told when you add something.
- **Repeating tasks**: a task can come back some days after it was done, at midnight where you are. Until then it waits under **Coming back**. Tap its circle, or nudge about it, to bring it back early. Each task shows who did it last.
- **Game mode**: off until someone turns it on, in Settings, for everyone in that space. A finished task then earns whoever ticked it 5, 10 or 20 points (**Worth**, on the task), at most once a day for each task, and undoing it takes them back. The bar on the Tasks tab shows the scores and opens the rewards: you set one for someone else, with a cost, they unlock it with their points, and you are told. **Done** clears one that happened. Taking back an unlocked reward returns the points. Turning the mode off keeps points and rewards.
- **Getting around**: tap a tab or swipe sideways.
- **Installable PWA**: the lists and photos you have seen stay readable offline. Changes need a connection.
- **Stays up to date**: when the app comes back to the front it looks whether a newer page is out, and loads it unless you are in the middle of something (`public/updates.js`). The Android app updates itself too (`android/README.md`).

Settings is a short menu that leads to a page each for people, your name, this Honeydew, game mode, notifications and the Android app (`#settings`, `#settings/people` and so on, in `public/people.js`). The owner changes the places under This Honeydew. Items and tasks with a place that is removed stay, without it.

## Spaces and sign-in

- **Who gets in:** Cloudflare Access confirms the address, with a code sent by email, and lets anyone who does that through. The app itself lets in only people who are in a space or open an invite link (`/?join=…`), so every route must go through `enter` in `src/spaces.js`, except the one that joins. A link works for one person, for 7 days. The first person ever to sign in owns the space that was there before.
- **Whose things:** `src/access.js` checks Access's signature on the sign-in, `src/spaces.js` finds the person's space, and every query in `src/worker.js` is limited to it. When you add a table or a route, limit it too, and add it to `test/spaces.test.mjs`.
- **Other Workers of ours** (honeydew-mcp) use the `OurWorkers` entrypoint, which trusts the address they pass on. It can't be reached from outside.
- **On an iPhone** (iOS 16.4 or later), notifications need the app on the Home Screen.

Notifications are Web Push, sent by the Worker itself (`src/push.js`). It makes its key on first use and keeps it in the `settings` table; if that is lost, everyone has to turn notifications on again. The Android app gets them as its own notifications (`android/README.md`), with its own subscription; its web view has no Web Push.

## Matching photos

`POST /api/identify` sends the photo and the names of up to 500 items to Workers AI in one question (`src/vision.js`), and answers `{ products: [{ name, item_id }] }`, with `item_id` null for something new. It compares names, not pictures, so an item with an unusual name may have to be picked by hand. The page (`public/batch.js`) sends a photo as soon as it is taken, three at a time, and saves nothing until the person picks what to do.

## Find a photo

Wikimedia Commons (everyday things) and Open Food Facts (groceries by brand) need no key. The page asks Commons itself (`public/commons.js`), because Commons limits searches by address and Workers share theirs. The Worker asks Open Food Facts (`src/photos.js`). Most of these photos may only be used with credit, so keep the credit under the photo and the links above the results.

Pexels works too, but it wasn't giving out new keys in December 2026, so the app doesn't ask for one. If it does again: whoever owns the first space, who runs the app, gets a key from <https://www.pexels.com/api/new/>, opens Honeydew at `/?pexels` and pastes it under **Find a photo**. The app checks it and keeps it in the `settings` table, for every household.

## For the Android app

The page offers `/android/honeydew.apk` to Android browsers. The deploy workflow puts that file there.

`GET /api/outstanding` answers `{ count, food: [{ id, name, photo, places, needed_at, list }], tasks: [{ id, name, places, created_at, icon }] }`: everything still to get or do. `food` is any item, and `list` is the name of its list. `/#list` opens Lists and `/#tasks` opens Tasks. `PUT /api/items/<id>/need` with `{ "needed": false }` and `PUT /api/tasks/<id>` with `{ "done": true }` clear one. An item that was got keeps its `list_id` and places, but no longer counts as outstanding; `{ "needed": false, "list_id": null }` takes it off its list.

The flat icons for tabs, places and tags are at the top of `public/index.html`. The app icon is `public/icons/icon.svg`; `melon.svg` is the melon alone, for the header and the Android launcher icon. The PNGs are drawn from them.

## Stack

Cloudflare Workers (API and static files), D1 for items, lists and tasks, R2 for photos, Workers AI for names. The front end is plain HTML, CSS and JS in `public/`, with no build step.

## Run locally

```sh
npm install
npm run dev        # http://localhost:8787, local D1 and R2
npm test
```

Name suggestions and matching photos don't work locally. Tests use a stand-in (`test/worker.js`).

## Deploy

A merge to `main` deploys it (`.github/workflows/app.yml`). `npm run deploy` creates the D1 database and R2 bucket if they don't exist, applies migrations and deploys.

The app was called food-inventory until 2026-12-23. Its database and bucket still are, because they hold the data. The old address leads here.

The app has no login of its own. Cloudflare Access is in front of the whole Worker, set up outside this repo; without it, nobody could sign in.
