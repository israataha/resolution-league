import { SvgXml } from 'react-native-svg';

import { brand } from '@/theme/brand';
import { svgs, type IconName } from './svgs.generated';

export type { IconName };

type Props = {
  name: IconName;
  size?: number;
  /** Recolors the ink (#2B2633) outlines, e.g. for a disabled state. Fills keep their brand colors. */
  color?: string;
};

/**
 * Draws one of the SVGs in assets/icons by file name (e.g. "plus", "home-active", "trophy").
 * Add an SVG to assets/icons/<group>/ and run `npm run icons` to make it available.
 */
export function Icon({ name, size = 24, color }: Props) {
  const xml = color ? svgs[name].split(brand.ink).join(color) : svgs[name];
  return <SvgXml xml={xml} width={size} height={size} />;
}
