# App handoff (Expo)

## Drop these into the Expo project

| From here | Put it at | Notes |
| --- | --- | --- |
| `src/api/contract.ts` | `src/api/contract.ts` | Every request and response type. Build a small typed fetch client on top of it. |
| `src/components/SplashAnimation.tsx` | `src/components/` | Animated splash: podiums rise, flag drops and waves. Needs `npx expo install react-native-svg`. Typechecked against React Native 0.79 types; not yet run on a device. |
| `assets/brand/` | `assets/brand/` | `mark.svg` (static logo), `splash-background.svg` (sky, clouds, mountain, pines), `colors.json` / `colors.css` (palette, source of truth). |
| `assets/icons/`, `assets/badges/` | `assets/` | PNG crops with white backgrounds. Fine on white cards; ask Brittany for transparent versions for the cream background. |
| `assets/motion/` | (not in the app) | `splash-animation.mp4` and `.gif` for the demo, README, or social posts. |
| `assets/reference/` | (not in the app) | The brand board and the original screen concepts. |

## Look and feel

- Fonts: Fraunces Bold for headings, DM Sans for everything else (`@expo-google-fonts/fraunces`, `@expo-google-fonts/dm-sans`).
- Background cream `#FFF9F3`, cards white with a stone `#E9E3DA` border, text ink `#2B2633`.
- Buttons with white text use deep coral `#B93E35` (white on coral `#FF6F61` is too low contrast).
- Profile pictures: each person's Bluesky avatar from `Actor.avatar`. Show initials on a palette colour when it is missing.

## Screens and the calls they make

Designs: https://claude.ai/artifact/8fnTPb1zhXQBsNY4thEWrg

| Screen | Calls |
| --- | --- |
| Splash | none (plays `SplashAnimation`, then Sign in) |
| Sign in | `POST /auth/login`, open `authorizeUrl`, receive `token` on your redirect URI, then `GET /me` |
| Home tab | `GET /leagues` |
| Find leagues | `GET /leagues/open?q=&duration=`, `POST /leagues/:id/join` |
| Join by link | `GET /invites/:code`, `POST /invites/:code/join` |
| League | `GET /leagues/:id` |
| Weekly check-in | `POST /leagues/:id/rounds/:n/checkin` (multipart, includes `mood`) |
| Vote | `GET /leagues/:id/rounds/:n` (entries where `isMine` is false), `POST .../vote` |
| Rounds / Round detail | `GET /leagues/:id/rounds`, `GET /leagues/:id/rounds/:n` |
| Standings | `GET /leagues/:id/standings` |
| Goals tab | `GET /me/goals?period=`, `POST /me/goals` |
| Profile tab | `GET /profiles/:did` (your did from `GET /me`) |

Every call except sign-in and invite previews sends `Authorization: Bearer <token>`.
In the mock, any token works and you are `you.bsky.social`.

## Splash setup

The native splash (`expo-splash-screen`) is a still image, so set it to the mark on the
peach sky colour `#FFB39E`. When the app loads, hide the native splash and render
`<SplashAnimation onDone={() => router.replace('/sign-in')} />`. It respects the
phone's reduce-motion setting.
