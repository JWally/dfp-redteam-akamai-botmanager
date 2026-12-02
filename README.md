# Akamai Bot Manager — sensor_data plaintext recovery (US Bank online banking)

Authorized **public-asset analysis** of the live Akamai Bot Manager sensor on
**US Bank online banking** (`onlinebanking.usbank.com/auth/login/`,
`_abck` + `bm_sz` cookies). No credentials, no customer data — public login
page rendered headlessly; telemetry observed locally.

## What we proved (live)

1. **🟢 Read — the full sensor-data model, in plaintext.** Hook
   `JSON.stringify` and the sensor builds its ~90-field `sensor_data` object
   client-side **before** sealing: screen/UA-CH/WebGL/timezone/language/
   hardware/connection/performance with Akamai's `s###` field numbering
   (`s035`=deviceMemory, `s037`=hardwareConcurrency, `s025`/`s029`=timezone,
   `s039`=connection, `s041`=UA, `s047`=UA-CH brands, `s067`/`s069`=WebGL
   vendor/renderer, `s071`/`s073`=unmasked real GPU strings, `s148`/`s151`/
   `s153`=fonts etc). Headless tells are visible in the clear
   (`HeadlessChrome/159` brands, SwiftShader renderer).
2. **The wire format** — the sensor POSTs
   `{"sensor_data":"…;…;…;\"<encrypted blob>\""}` to the randomized sensor path
   (`/coY8i6NUUjXCZAaKPCMgvNqA-Rs/…/Z5EERGBiI`); the blob is the sealed
   compact encoding of that exact object.
3. **`_abck`/`bm_sz` cookies** are set from the sensor/challenge response —
   server-issued session state keyed to the sealed sensor snapshot.

Honest boundary: we recovered the **client-side plaintext model** and the
exact sealed-POST format, but the **blob ciphertext is server-keyed** (not
re-forged here) and the `_abck` verdict logic stays server-side.

## Files

- `scripts/akamai-sweep.mjs` — hardened primitive sweep (JSON.stringify /
  btoa / atob / unescape / XHR / fetch / beacon / cookie hooks) for any
  Akamai-protected site.
- `results/usbank-sensor-sweep.json` — live captures incl. the full plaintext
  `sensor_data` (multiple beats) and the `sensor_data` POSTs.
- `results/usbank-sensor-639kb.js` — the 639 KB sensor bundle.
- `AKAMAI_BOTMANAGER_2026_12_01.md` — full details.

Requires `node` + `playwright` (+ chromium).