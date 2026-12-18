import type { OptimalCount } from '../../math/solver';
import type { Constraint } from '../../math/constraints';

// Target, written optimum, exact count, minimum multiplications, maximum multiplications.
export type CatalogueRow = [number, string, OptimalCount, number, number];
export interface CataloguePool {
  family: string;
  experimental: Constraint[];
  rows: CatalogueRow[];
  raw: number;
  admissible: number;
  states: number;
  rejected: string[];
}
export type Catalogue = Record<string, CataloguePool>;
