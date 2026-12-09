// Brand tokens. Source of truth: assets/brand/colors.json (keep in sync).
export const brand = {
  coral: '#FF6F61',
  /** Use for buttons with white text (white on coral is too low contrast). */
  deepCoral: '#B93E35',
  peach: '#FFB39E',
  gold: '#F6C34A',
  teamBlue: '#7CAEDB',
  mint: '#CBEED7',
  lavender: '#D9D7FF',
  cream: '#FFF9F3',
  white: '#FFFFFF',
  stone: '#E9E3DA',
  ink: '#2B2633',
} as const;

export const fonts = {
  heading: 'Fraunces_700Bold',
  body: 'DMSans_400Regular',
  bodyMedium: 'DMSans_500Medium',
  bodyBold: 'DMSans_700Bold',
} as const;

/** Text and UI tones from the screen designs (derived from the palette). */
export const ink = {
  muted: '#6B6470',
  /** Pressed state of deep-coral buttons, and their bottom edge. */
  deepCoralDark: '#8F2F28',
} as const;

/** Status pill colours: background and text. */
export const pillTones = {
  coral: { bg: '#FFEDE4', fg: brand.deepCoral },
  neutral: { bg: '#F3EEE6', fg: '#4A4452' },
  ok: { bg: brand.mint, fg: '#1F5A36' },
  gold: { bg: '#FDF0CC', fg: '#6E4E00' },
} as const;
export type PillTone = keyof typeof pillTones;

/** Soft tile behind category icons. */
export const tileColors = ['#FFF1E8', '#E6F1FA', '#EFEEFF', '#E8F6EC', '#FDF5DC'] as const;

export const radius = { card: 20, button: 16, tile: 16 } as const;

/** Palette for initials avatars when an Actor has no avatar. */
export const avatarColors = [brand.coral, brand.teamBlue, brand.gold, brand.mint, brand.lavender, brand.peach] as const;
