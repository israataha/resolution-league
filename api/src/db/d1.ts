import type { Db } from './types';

/** Wrap the Worker's D1 binding. Fails to compile if D1's shape ever drifts from `Db`. */
export const fromD1 = (d1: D1Database): Db => d1;
