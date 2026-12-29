import type { BuildWindow } from './windows';

export const MAX_MATH_CATALOGUE_BYTES = 2_000_000;
export const mathPoolKey = (id: string, window: BuildWindow, variant: number) => `${id}:${window}:${variant}`;
