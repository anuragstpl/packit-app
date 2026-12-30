# Pack It 3D

A packing puzzle for Android and iOS. Each level is a container and a tray of chunky 3D
pieces: drag a piece up and drop it in, and it falls until it lands on the floor or on
another piece. Turn it, tip it onto its side, and fill the container exactly. Levels move
from a lunch tray to a parcel, a suitcase, a car boot and a moving truck; there's a new
daily box every day, with a streak.

Every level is made from its number by the Rust core: it cuts the container into pieces,
then checks they can really be dropped in one by one from above, so every level can be
solved. Hints show the next piece and where it goes (or which piece to take out).

Free, with ads from Google AdMob: a banner on menu screens only (never while you play), an
optional video for a hint when you've run out, and an occasional full-screen ad between
levels (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and a
TypeScript interface drawn in 3D with [three.js](https://threejs.org).

## Layout

| Path | What |
| --- | --- |
| `crates/packit-core` | Levels (cutting, solvability), orientations, drops, hints, stars, the daily box, progress (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/scene.ts` | The 3D view: container, pieces, the tray, dragging, landing preview, the lid closing |
| `src/screens.ts` | Title (a box packing itself), the game, results, levels, settings |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/packit-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
