import { countGraphemes } from 'unicode-segmenter/grapheme';

// The league record allows 80 graphemes and 800 UTF-8 bytes.
export function validLeagueName(name: string) {
  const trimmed = name.trim();
  return trimmed.length > 0 && trimmed.length <= 800
    && new TextEncoder().encode(trimmed).length <= 800 && countGraphemes(trimmed) <= 80;
}
