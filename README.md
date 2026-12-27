# TikTok TV (TizenBrew module)

Opens TikTok's website full-screen on a Samsung Tizen TV via [TizenBrew](https://github.com/reisxd/TizenBrew) and maps the remote:

| Remote | Action |
|---|---|
| Down / Up (or Next / Prev) | Next / previous video |
| OK (or Play/Pause) | Play / pause, unmutes on first press |
| Right / Left (or FF / Rewind) | Seek ±5 s |
| Back | Close popup, otherwise exit |
| Red | Show usage stats overlay |

Also hides "get the app" banners and skips the login popup.

## Changes in this copy
- TikTok's sign-up and birthday box: the add-on switches it to **Log in → QR code**, so no mouse is needed.
- In any popup, the arrows move a blue highlight and OK presses it.
- Green or Blue = go straight to sign-in with a QR code.

Original: [Shazamzafar/tiktok-tizen](https://github.com/Shazamzafar/tiktok-tizen) (MIT).

## Install
TizenBrew → Archive (Module Manager) → **Add GitHub Module** → `biggiesmallz1216/fred-tiktok-tv`

## Telemetry
Counters live in the TV's localStorage (`tttv.stats`) and never leave the TV. Press **Red** to view them.
`nav.button` / `nav.scroll` / `navFailed` show which navigation method works, so a TikTok layout change is visible instead of silently breaking.
