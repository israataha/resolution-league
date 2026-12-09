# Assets (for Israa)

Everything the app draws lives here. Colors and fonts are in code: `src/theme/brand.ts`.

| Folder | What | How the app uses it |
| --- | --- | --- |
| `brand/` | Logo mark (static and animated), wordmark, splash background, `colors.json` | Splash and sign-in. `colors.json` is the palette source of truth. |
| `illustrations/` | Mountain landscape, cheering friends | Empty states and onboarding (PNG, `require()` into an `Image`). |
| `icons/tabs/` | Home, Goals, Profile, each active and inactive (34×34) | Already wired into `src/app/(tabs)/_layout.tsx`. |
| `icons/ui/` | back, close, plus, search, lock, link, camera, vote, leaderboard, check-in, plan, on-track, mixed, off-track | Buttons, headers, the check-in mood picker. |
| `icons/category/` | reading, writing, running, wellness, habit, calendar | Goal and league categories. |
| `icons/badges/` | crown, medal, trophy, trophy-award, sprout, mountain, flame, mountain-flag | Awards and profile. `mountain-flag` is the hero, `trophy-award` is for profile, `medal` is the ribbon award. |
| `fonts/` | Template font only | Fraunces and DM Sans come from `@expo-google-fonts` packages. |

## Using an icon

```tsx
import { Icon } from '@/components/icons/Icon';

<Icon name="plus" size={24} />
<Icon name="trophy-award" size={64} />
<Icon name="lock" size={16} color="#B93E35" />   // recolors the ink outlines only
```

`name` is the SVG's file name without `.svg`, and it is type-checked.

## Adding or replacing an icon

1. Drop the SVG into the right folder under `assets/icons/` (file names must be unique across folders).
2. Run `npm run icons`. It regenerates `src/components/icons/svgs.generated.ts`.
3. Commit the SVG and the generated file together.

Keep the ink outline `#2B2633` so `color` recoloring works, and leave the background transparent.

## Not used yet

The old PNG icon crops (white backgrounds) are superseded by these SVGs. The reference boards, the splash `.mp4`/`.gif`, and the original screen designs are still in `plan/` for reference only.
