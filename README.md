# Akamai Bot Manager — `sensor_data` Plaintext Recovery (US Bank Online Banking)

Akamai's sensor builds its entire ~90-field `sensor_data` object in plaintext on the client and only *then* seals it — so a single `JSON.stringify` hook hands you the whole model, `HeadlessChrome/159` brands and SwiftShader renderer included, in the clear. The sharpest surprise: the sensor is **same-origin** (a randomized path on the protected site), so its stack frames aren't sanitized and it's trivially instrumentable from a page hop. The seal is confidentiality for the server, not a MAC — it stops *forging*, not *reading*.

## At a Glance

| | |
|---|---|
| **Status** | 🟢 Read · 🔴 Tamper · 🔴 Mint · ⚪ Verdict (untested) |
| **Proof model** | Plaintext `sensor_data` object → serialized → sealed (server-keyed ciphertext blob) → POST; server returns `_abck` + `bm_sz` |
| **Reviewed grade** | 3 |
| **Scope** | Client-side plaintext recovery + sealed-POST format only. No protected action tested; `_abck` cookies observed only. |
| **Target** | Live Akamai Bot Manager on `onlinebanking.usbank.com/auth/login/` |
| **Atlas** | [dfp-redteam-index](https://github.com/JWally/dfp-redteam-index) · [Bot Managers dossier](https://github.com/JWally/dfp-redteam-index/blob/main/dossiers/01-bot-managers-and-challenges.md) · [Integration & API shapes](https://github.com/JWally/dfp-redteam-index/blob/main/guides/INTEGRATION_AND_API_SHAPES.md) · [Quirks & Novelties](https://github.com/JWally/dfp-redteam-index/blob/main/guides/QUIRKS_AND_NOVELTIES.md) · [Proof Models & Crypto](https://github.com/JWally/dfp-redteam-index/blob/main/guides/PROOF_MODELS_AND_CRYPTO.md) |

## How It Works & Integrates

Akamai sits **in the request path** at the CDN edge. The client runs the vendor's sensor JS; the edge correlates the sensor's out-of-band signal with the request — no application code makes a call.

- **Sensor:** a ~104 KB same-origin randomized-path script (`/aC7npY/F/h/ULRor6llGg/…/GGYo`, rotating per session). Same-origin matters: unlike a cross-origin third-party tag, it lives in the merchant's own origin, so stack frames are readable and it's trivially instrumentable from a page hop.
- **Public facade:** `window.bmak` is the tiny surface the merchant bundle calls — `firstLoad`, `form_submit`, `get_telemetry`, `listFunctions`, `applyFunc`, `startTs`. `bmak.get_telemetry()` returns the very `sensor_data` string a hook would capture — no need to reverse the sensor to pull telemetry.
- **Wire format:** the sensor POSTs `{"sensor_data":"3;0;1;0;4339763;<ver>;<signals>;\"<sealed blob>\""}` to the randomized path. The `;`-delimited header (version, page counts, timing, signals) precedes the quoted sealed blob — the compacted/encrypted serialization of the plaintext object.
- **Session state:** `_abck` (`~-1~` unverified / `~0~` validated) + `bm_sz`, server-issued after the sensor/challenge exchange.
- **Server API shape:** Edge Bot Score 0–100 (0–29 human, 30–69 gray, 70–100 bot) → Response Segment (Cautious/Strict/Aggressive); optional `Akamai-Bot` origin header. What the backend **withholds**: individual signal attribution and exact weights are opaque at the edge; `_abck` carries only coarse state.

## How We Took It Apart

The chokepoint is `JSON.stringify`. The sensor calls it right before sealing, so hooking it dumps the exact `sensor_data` object with all `s###` fields, `din` dimension probes, `mst` timing vector, `dsi` device/perf signals, and the `sww` high-entropy block. The money shot was getting the pre-seal plaintext and the sealed POST in one page load.

A **second pass corrected a load-bearing mistake** in the first: the 639 KB artifact (`main-9afa6cfe…js`) is the **merchant's** main bundle, *not* the Akamai sensor. The real sensor is a **104,238-byte** randomized-path script. That pass also established:

- The sensor spawns a **6,643-byte `SharedWorker` blob** that runs a **61-extension `chrome-extension://<id>/<resource>` HEAD-probe sweep** in ten-wide batches and returns `avgLatency|mask0,mask1,mask2`.
- The worker also reads `navigator.userAgentData.getHighEntropyValues([…])`, WebGL1/2 unmasked vendor/renderer via `OffscreenCanvas`, timezone, `oscpu`, `deviceMemory`, `hardwareConcurrency`, languages, platform, UA, appVersion.

Behind the plaintext model the **sealed blob stays opaque** — server-keyed, not re-forged in either pass. The `_abck` verdict logic stays server-side.

## Signals, Tells & Live Behavior

The `s###` catalog is public, and the field → API mapping was verified by perturbation. Headline examples from live captures (US Bank login, headless Chrome):

- `s025`/`s029` — timezone + zone (`"America/Chicago"`)
- `s035` — `navigator.deviceMemory` (`32`)
- `s037` — `navigator.hardwareConcurrency` (`12`)
- `s039` — `navigator.connection.effectiveType` (`["4g", 0, "null"]`)
- `s041` — `navigator.userAgent`
- `s045` — `navigator.platform` (`"Linux x86_64"`)
- `s047` — `navigator.userAgentData.brands` (**`HeadlessChrome/159`/`151` preserved in the clear**)
- `s061` — full Chrome version
- `s067`/`s069` — WebGL vendor/renderer (**`SwiftShader` in the clear**)
- `s071`/`s073` — **unmasked** WebGL vendor/renderer (also SwiftShader under headless)
- `s148`/`s151`/`s153` — font probes count (`4911/3893/540` in Chrome, `4559/4027/966` in Patchright — a real discriminator)
- `s157` — `[1,1,1,1,1,1,0]` (Chrome) vs `[1,1,1,1,1,1,1]` (Patchright); the one client-side bit that moved between tools
- `s158` — canvas hash
- `s177` / `s183` — WebGL params/limits
- `s225` — color scheme

`din` carries dimension, UA, and `adp` probe vectors. `mst` carries per-beat timing/entropy. `dvc` is a device-coherence token (`"ack7jcki7dikc7acf2ik,16,a+k+i+e+d+c+b+j+l+h+"`).

**Same-bots matrix:** the live readtap fingerprint showed **34 distinct reads, 903 calls, 21 call kinds, 37 listeners, 1 worker blob — Chrome vs Patchright identical on every single one.** The only client-side discriminator between them is `s157`'s last bit and timing. **Camoufox produced no plaintext model** (worker/evaluate world isolation) — `_abck` still set, so a forged telemetry stream would *pass* on that path, unobserved.

## Quirks & Novelties

- **Same-origin sensor** defeats CSP/third-party blockers. Its stack is readable — the reason it's RE-able, but also why it's locally debuggable.
- **`SharedWorker` 61-extension sweep** — presence-only, no extension APIs, no permissions prompts. Same technique class as LinkedIn's "BrowserGate" (Apr 2026, 6,236 IDs) but vendor-scale (61 for Akamai). Notable IDs include 1Password/Bitwarden/LastPass, ad blockers, and **Claude** (`fcoeoabgfenejglbffodgkkbkcdhcgfn`).
- **Worker-realm probes** (WebGL via `OffscreenCanvas`, `getHighEntropyValues`) escape main-thread patching — probe in the realm the tool isn't watching.
- **Native-integrity battery**: 561 `Object.getOwnPropertyDescriptor`, 182 `Object.defineProperty`, 24 `Function#toString`, 7 `Object.getOwnPropertyNames` — same class as Forter/Arkose/DataDome.
- **`autofill@document` + `change@CookieStore`** listeners — browser-specific "is this really a person filling a form" tells and async cookie-jar tamper detection.
- **`pointermove`-coalescing + scroll-deadzone keys** — a *passive* `pointermove` handler records `getCoalescedEvents()` (the browser's real frame-aligned merge of high-frequency input) plus a scroll deadzone profile. Honest behavioral signal: passive, frame-aligned, coalesced, server-modelled.
- **Stack note:** US Bank login also loads the TransUnion TruValidate snare (`/Proxy/iojs/general5/static_wdp.js`) via first-party proxy — two device sensors on one page.

## Strengths, Weaknesses & Builder Takeaway

**Copy**
- Same-origin (defeats blockers), **plaintext-first** (server can run cheap checks before decrypting), and **worker-realm probes** (escape main-thread patching).
- Native-integrity battery (getOwnPropertyDescriptor / defineProperty counts) — cheap and discriminating.
- `autofill` + `CookieStore` listeners — real, under-used tells.
- Passive, frame-aligned, coalesced behavioral streams — let the server do the modelling.

**Avoid**
- Relying on the *seal* as the security gate — the sealed blob is not a MAC; it's confidentiality for the server, and doesn't stop a scripted client from asserting whatever it likes about the shape.
- Client-side `isTrusted` checks alone — Akamai's `_webdriver` counting is server-evaluated, not client-enforced; a clean-credential clean-IP Patchright session is indistinguishable at every read key we saw.

**Missing:** an `isTrusted` gate on the extension sweep / SharedWorker reads, and a server-side PoW whose *result* is bound to `_abck` testably.

**Failure modes observed:** headless tells ship in the clear (`HeadlessChrome/*` brands, SwiftShader renderer/vendor, `_webdriver` presence) — a server-side scorer that has to work on those values cannot trust the field shape it receives. Patchright defeated the extension sweep's discrimination on most fields (34/34 reads, 903/903 calls, 21/21 kinds, 37/37 listeners); only `s157` and font counters differed. Camoufox's world isolation meant no plaintext model at all — a blind spot.

## Demo, Artifacts & Files

Live capture of the plaintext `sensor_data` model and the sealed POST, from the sweep:

```bash
node scripts/akamai-sweep.mjs https://onlinebanking.usbank.com/auth/login/ usbank
# -> results/*.json: JSON.stringify hooks (full plaintext sensor_data beats),
#    sensor_data POST bodies, cookie sets, 639KB sensor bundle
```

Requires `node` + `playwright` (Chromium).

**Files**
- `scripts/akamai-sweep.mjs` — hardened primitive sweep (JSON.stringify / btoa / atob / unescape / XHR / fetch / beacon / cookie hooks) for any Akamai-protected site.
- `results/usbank-sensor-sweep.json` — live captures incl. the full plaintext `sensor_data` (multiple beats) and the `sensor_data` POSTs.
- `results/usbank-sensor-639kb.js` — the 639 KB bundle (merchant main bundle, *not* the sensor — see §How We Took It Apart).
- `AKAMAI_BOTMANAGER_2026_12_01.md` — full details.

**Scope & caveats:** client-side plaintext recovery + sealed-POST format only. `_abck` verdict logic is server-side and untested; no submit, no credentials, no replay. `_abck` length varies by tool (789 Chrome / 763 Patchright / 817 Camoufox); the sealed blob was never re-forged. Worker-side capability probes were read from a captured blob but the extension hit-set was not verified against a known-extension inventory on this run. Network-layer signals (TLS/JA3/JA4, HTTP/2, IP) untouched, as always.
