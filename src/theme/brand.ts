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

/** Palette for initials avatars when an Actor has no avatar. */
export const avatarColors = [brand.coral, brand.teamBlue, brand.gold, brand.mint, brand.lavender, brand.peach] as const;
