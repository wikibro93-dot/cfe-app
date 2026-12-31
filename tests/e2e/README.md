# CFE Playwright end-to-end tests

The multi-scenario launch test, automated: a real browser drives the real
app (production build) against a throwaway Postgres, on every PR.

## What is covered

| Spec | Covers |
| --- | --- |
| `post-dish.spec.ts` | Post with a photo → feed + detail; edit on a fresh load (the 25 Dec `data.dish` bug) |
| `gallery.spec.ts` | 3-photo gallery switching; 1-photo dish has no thumbnails; feed card shows the first photo |
| `swap-flow.spec.ts` | Full credits swap loop; credits move exactly once; double submit creates no duplicate |
| `wrong-inputs.spec.ts` | Empty title, past/inverted window, price over cap, negative price, no location, over-balance donate, empty display name |
| `direct-swap.spec.ts` | Direct swap with no dish shows the alert; with a dish it attaches the offered dish |
| `auth.spec.ts` | Sign-out sticks (no silent re-auth); anonymous feed/dish, no Request Swap |
| `geolocation.spec.ts` | Live location granted (pin + city/country from the pin), denied (exact error, form intact), map tap, zoom never moves the pin |
| `distance.spec.ts` | Displayed distance vs an independent haversine at ~1 km and ~8 km; Lahore-centre fallback with no viewer location |
| `multi-scenario.spec.ts` | The real flows that caught live gaps on 30 Dec 2026: 25 km swap gate (API + UI), direct-swap no-offer / stale-offer refusal at confirm, driving ETA + OSRM road route, credits exactly once, share gate, multi-day pickup end date, track-page apostrophe, no phone numbers in the swap payload |

## Design rules

- **No Google.** Auth is a minted `cfe_token` JWT cookie for seeded test
  users. Google sign-in is never automated.
- **No production data.** `global-setup.ts` wipes the target database and
  refuses to run unless `DATABASE_URL` points at localhost / 127.0.0.1 /
  `postgres`. CI uses a Postgres 16 service container; nothing else.
- **No mocks of app logic.** Distances are checked against an independent
  haversine computed in the test; the app's real computation runs end to
  end. Seeded pins and emulated coordinates are the only test inputs.
- **Real photo uploads.** The post test uploads through the UI; the gallery
  tests upload through Cloudinary's unsigned preset (the same endpoint the
  browser uses). Seeded dishes otherwise use a Cloudinary-shaped
  placeholder URL, which is only asserted on as an attribute.
- **External dependencies:** photo upload needs Cloudinary (public cloud
  name in CI); dish city/country come from an OpenStreetMap Nominatim
  reverse-geocode of the pin. If either service is down, the affected test
  fails loudly rather than silently passing.
- **No Mapbox token in CI.** The address lookup degrades to a "tap the
  map" hint; the post test asserts that degradation when the token is
  absent.
- **Serial, one worker.** The suite shares one database and the API rate
  limit is 30 writes/minute per IP.

## Running locally

```bash
# 1. A local Postgres (any empty database), e.g.:
#    createdb cfe_e2e
# 2. Install + generate + sync schema:
npm ci
npx prisma generate
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cfe_e2e npx prisma db push
# 3. Run the suite (it builds and starts the app itself):
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/cfe_e2e \
  DATABASE_ADAPTER=pg \
  JWT_SECRET=$(openssl rand -base64 32) \
  NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=dudupfhia \
  npx playwright test
```

`DATABASE_ADAPTER=pg` makes `lib/db.ts` use a plain Postgres pool instead
of the Neon HTTP adapter (which can only reach Neon). Production never sets
it, so the production code path is unchanged. The test server runs with
`NODE_ENV=test` so the auth cookie is not `Secure` over plain
http://localhost (otherwise sign-in and logout could not work in tests).

## What is NOT covered here

- The real Google sign-in button (Google blocks automated sign-ins).
- Real device GPS (emulated coordinates only; the live-GPS check stays a
  manual phone step).
- The live production site (these tests run against a preview/local build
  with test data; the post-deploy smoke check stays manual).
