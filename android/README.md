# Honeydew for Android

For Android 10 and later: the Honeydew web app full screen, with what a web page can't do:

- **Widget**: how many things are left, and as many of them as fit. Open tasks come first, then things to get. Each widget has its own settings (hold it, then tap its settings button): everything, tasks only or things to get only; one place or all; small, normal or large text; and a background that lets the wallpaper show through. A task's badge shows on its row.
- **Daily reminders**: at about 9 AM, one notification for tasks and one for things to get, if anything is left.
  Opened, each line shows its badge (a cart for something to get) and its place. **Done** ticks off the first task
  without opening the app. Each stays up to date while it shows and goes away when nothing is left. Each has its own
  channel in Android's notification settings, so either can be turned off. To change the time, hold the app icon and
  pick **Reminder time**.
- **Nudges, and things others add**: native notifications, at once. Tapping one opens the page it is about.
  Turn each kind off in Android's settings, or with **Notification settings** on the People screen.

The widget and the reminder refresh about every 30 minutes, and right after you leave the app. Android may delay this to save battery.

## Signing in

There is no password or key in the app. You sign in to Cloudflare Access once inside it, and the widget
and reminder read `/api/outstanding` with that sign-in. It lasts 30 days (`session_duration` in
the Access app). When it runs out, the widget and one notification ask you to sign in again.

## Messages from the others

To the web app, a phone is one more browser: `Push.java` makes a Web Push subscription with the Worker's own key
and saves it with `PUT /api/push`, so `src/push.js` needs nothing special. Google's service (FCM) carries the
messages, encrypted, and there is no Firebase project, key or file to keep. Two UnifiedPush libraries do the
registering and decrypting. It needs Google Play services. The app takes its subscription back when these
notifications are turned off.

`HoneydewAndroid/<version>` in the user agent tells the page that it runs in this app.

## Photos

A single photo comes from the phone's camera app. **Several photos** uses the camera inside the page, so Android asks
once to allow the camera. The page gets the camera only for the app's own address, and never the microphone.

## Installing and updating

A merge to `main` builds the app (`.github/workflows/app.yml`) and serves it from the web app, behind the same
sign-in: `/android/honeydew.apk`. Open that on the phone for the first install.

After that it updates itself from this repo's [releases](https://github.com/alexjpaz-incubator/honeydew/releases). Allow it once,
when it asks. From Android 12 updates install by themselves while the app isn't open. On Android 10 and 11 a notification asks for a tap.
The code is `updater/`, shared by our Android apps.

It looks every 6 hours or so, and about 10 minutes after the app was used, never while it is open. **Update now**
on the People screen looks at once and installs over the open app. The page asks with a link to `honeydew:update`, and shows the
version from the user agent. An app older than 102 can't update itself: the page says so on every screen and links to the
newest release, to install once by hand (`public/updates.js`).

Android only accepts updates signed with the same key. The first deploy makes the key and keeps it in the
private R2 bucket as `honeydew-android-signing-key.json`. **If it is lost, the app must be
uninstalled and installed again.**

## Building

Needs a JDK (17 or later) and the Android SDK.

```sh
./gradlew testDebugUnitTest lintDebug assembleDebug
```

The web app's address is `honeydew.url` in `gradle.properties`.
