import type { ReactNode } from 'react';
import { useDesktop } from './useDesktop';

/** Use the same cards and actions on desktop and in the mobile scrolling column. */
export function CardGrid({ children }: { children: ReactNode }) {
  return useDesktop() ? <div className="rl-grid">{children}</div> : <>{children}</>;
}
