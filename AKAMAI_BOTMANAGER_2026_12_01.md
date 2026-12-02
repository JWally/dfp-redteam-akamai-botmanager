# Akamai Bot Manager — sensor_data plaintext recovery (live, US Bank)

**Date:** 2026-12-01
**Target:** live Akamai Bot Manager on **onlinebanking.usbank.com/auth/login/**
(`_abck` + `bm_sz` cookies confirmed). Same technique family as the other DFP
repos: find the sensor, hook the serialization chokepoint, recover the
plaintext model.

---

## 1. Sensor footprint

- Randomized-path sensor script:
  `/coY8i6NUUjXCZAaKPCMgvNqA-Rs/9pD1DkfY9iO3JkaJ/UEZsSQ/JR/Z5EERGBiI`
  (639 KB obfuscated bundle; also `/…/pSD1/UBRbSQ/ET/…` variants).
- Sensor POST (XHR) to the same randomized path:
  `{"sensor_data":"3;0;1;0;4339763;<ver>;<signals>;\"<sealed blob>\""}`
- Cookies: `_abck`, `bm_sz` (server-issued after sensor/challenge exchange).
- Stack note: US Bank login also loads the TransUnion TruValidate snare
  (`/Proxy/iojs/general5/static_wdp.js`) via first-party proxy — two device
  sensors on one page.

## 2. Plaintext sensor_data (recovered via JSON.stringify hook)

The sensor serializes its full capture with `JSON.stringify` before sealing.
Hooking it yields the complete object (see `results/usbank-sensor-sweep.json`
for multiple beats). Key fields:

```
ver   : "9yGrq2cUNcjyCVRfZ5hbGWlZyP8PZI/uJUHAgyWm8jw="   (version token)
fpt   : ";-1;dis;;true;true;true;360;true;24;24;true;false;-1"  (fingerprint timing)
fpc   : "4395"                                               (fp probe count)
din   : [ {asw:1440},{hal:…},{ran:"0.698…"},{adp:"cpen:0,i1:0,dm:0,…"}, {nal:"en-US"},
          {ua:"Mozilla/5.0 …Chrome/131…"}, {ash:900},{she:900},{wow:1440},{wiw:1440}, … ]
       (dimension/UA/adp probe set, in order)
mst   : [ {kevl},{mevl},{tevl},{devl},{dmvl},{pevl},{tovl},{delt},{it},{sts},{fct},
          {dd2},{kc},{mc},{ww8},{pc},{tc},{ssts},{tst},{rval:"-1"},{rcfp:"-1"},
          {nfas},{jsrf:"PiZtE"},{jsrf1},{jsrf2},{signals:"0"},{mwd:"1"},{hea},
          {dvc:"ack7jcki7dikc7acf2ik,16,a+k+i+e+d+c+b+j+l+h+"},{srd:"0"},
          {tid:"757712d8-a1ce-401c-955a-cfa02aecf502"} ]
dsi   : [ {get},{set:"0"},{ico:"-2"},{ift:"3"},{xof:"12,0,0,0,32"},{xot:"…"},
          {wev:"Google Inc. (Google);wev;Google Inc. (Google)"},            // WebGL vendor
          {wre:"ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) …))"}, // renderer
          {wdr:"1"},{iks},{lds:"1"},{sst} ]
sww   : { s024:-1, swrt, wrt, s025:"Tue Dec 01 2026 …", s027:null,
          s029:"America/Chicago", s031:"en-US", s033:["en-US"], s035:32,      // deviceMemory
          s037:12,                                                            // hwConcurrency
          s039:["4g",0,"null"], s041:"Mozilla/5.0 …", s043:"5.0 (X11; …)",
          s045:"Linux x86_64", s047:[{brand:"HeadlessChrome",version:"159"},…],
          s051:"x86", s053:"64", s057:"Linux", s061:"159.0.8154.6", s063:false,
          s065:[{brand:"HeadlessChrome",version:"159.0.8154.6"},…],
          s067:"Google Inc. (Google)", s069:"ANGLE (…SwiftShader…)",
          s071:"Google Inc. (Google)", s073:"ANGLE (…SwiftShader…)" }
s157  : "[1,1,1,1,1,1,1]"            // screen/font vector
s158  : "d8ed7f9b"                   // canvas-ish hash
s177  : "s1:-90|s2:discrete|s3:0,1,1,0|s4:explicit|s5:2048,1024"   // WebGL params
s183  : "ecc63017|s1:32|s2:31|s3:14|s4:1,1|s5:1,1023|s6:8192,8192|s7:8192|s8:60|s9:128|s10:-8" // WebGL limits
s225  : "rgb(0, 117, 255)|rgb(16, 16, 16)"   // color scheme
```

Notably **all headless tells are in the clear**: UA-CH brand
`HeadlessChrome/159`, unmasked SwiftShader renderer, `dvc` probe vector,
timezone/language. The `s###` numbering matches the public Akamai sensor field
catalog (s025 timezone, s029 zone, s035 deviceMemory, s037 cores, s041 UA,
s047 UA-CH, s067/69 webgl vendor/renderer, s071/73 real GPU, s148+ fonts).

## 3. Wire format

```json
POST /coY8i6NUUjXCZAaKPCMgvNqA-Rs/9pD1DkfY9iO3JkaJ/UEZsSQ/JR/Z5EERGBiI
{"sensor_data":"3;0;1;0;4339763;9yGrq2cUNcjyCVRfZ5hbGWlZyP8PZI/uJUHAgyWm8jw=;
                9,31,0,0,3,0;\"b1**rr0@V_BguG6G~pi5ZXYI&S`iqvXWwd^cW9-…\"ZTc…"}
```

The `;`-delimited header (version, page counts, timing, signals) precedes the
quoted sealed blob — the compacted/encrypted serialization of the §2 object.

## 4. Honest boundary

- Recovered: client-side **plaintext model** + exact sealed-POST format +
  field catalog. Server acceptance/verdict (the `_abck` challenge logic) is
  server-side and unverified here.
- The sealed blob is server-keyed ciphertext (not re-forged in this pass).
- Network-layer signals (TLS/JA3/JA4, HTTP/2, IP) untouched, as always.

## 5. Repro

```bash
node scripts/akamai-sweep.mjs https://onlinebanking.usbank.com/auth/login/ usbank
# -> results/*.json: JSON.stringify hooks (full plaintext sensor_data beats),
#    sensor_data POST bodies, cookie sets, 639KB sensor bundle
```

Requires `node` + `playwright` (Chromium).