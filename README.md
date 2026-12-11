# Mi Box Remote

Android phone app that controls a Xiaomi Mi Box / Mi TV Stick / Xiaomi TV Box over Wi‑Fi using ADB (port 5555).

**Buttons:** D-pad + OK, Back, Home, Menu, Settings, Power, Play/Pause, Rewind, Fast-forward, Vol +/−, Mute, and a text box that types into the TV (handy for YouTube/Netflix search). Phone volume keys also control the TV while connected.

## 1. Prepare the TV box (one time)

1. **Settings → Device Preferences → About → Build** — click it 7 times until "You are now a developer".
2. **Settings → Device Preferences → Developer options** → turn on **USB debugging** (on some boxes also **Network debugging / ADB over network**).
3. Find the box's IP: **Settings → Network & Internet → your Wi‑Fi**.

Phone and TV box must be on the same Wi‑Fi.

## 2. Build the APK

**Option A — GitHub (no Android Studio):** push this folder to a GitHub repo. The *Build APK* workflow runs automatically; download `MiBoxRemote-apk` from the run's **Artifacts** section.

**Option B — Android Studio:** File → Open → this folder → Run (or Build → Build APK).

## 3. First connect

Open the app — it searches your Wi‑Fi and connects to the box automatically (if it finds several, it asks which one). The TV shows **"Allow USB debugging?"** — tick **Always allow from this computer** and press **OK** with the physical remote. Next time the app goes straight to the last box. **Find** re-searches; you can also type an IP and tap **Connect**.

## Fast mode ⚡

On connect, the app copies itself to the box (`/data/local/tmp`) and starts a small key-injector there, the same trick scrcpy uses. Key presses then go down an open pipe and land almost instantly, instead of the ~300 ms each `input keyevent` costs. Hold an arrow or volume key to repeat quickly. The status line shows **⚡ fast mode**; if the box refuses the injector it says **compatibility mode** and still works, just slower.

## Troubleshooting

- **Connection refused** — ADB isn't listening on port 5555. Toggle USB debugging off/on, or reboot the box.
- **Newer Google TV boxes (Android 12+)** that only offer *Wireless debugging* with a pairing code: plug in once to a PC and run `adb tcpip 5555`, or enable it from a PC with `adb pair` + `adb tcpip 5555`. Survives until reboot.
- Anyone on your Wi‑Fi with an authorised key can control the box while USB debugging is on — turn it off if you stop using the app.
