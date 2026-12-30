# The Android app

The pages come from `../web`, the same as in the Windows app. This folder adds what a phone needs:

- `src/reader/`: the program, in plain Java with no libraries. `MainActivity` shows the pages in Android's WebView, `Assets` answers their requests from the files inside the app, and `Bridge` lists everything a page may ask the phone to do.
- `page/phone.js` and `page/phone.css`: the phone's layout. `page/bridge.js`: the link to the program. `page/phone-update.js`: Check for updates.
- `build.sh`: builds the app with the Android SDK's own tools, without Gradle.

## The signing key

Android installs an update only if it is signed with the same key as the app on the phone. The key is **not** in this repository, which is public.
GitHub gets it from the repository secret `ANDROID_KEY` (Settings, Secrets and variables, Actions). Its form is `password:base64 of a PKCS12 key store`.
Keep your own copy safe. If the key is lost, new versions can't replace the installed app: it would have to be removed and installed again.

## Trying it

`tests/android.py` goes through the app on an emulator with real touches. Its pictures of the screen are on the **Actions** tab, under `phone-pictures`.
