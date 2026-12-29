import type { Config } from "./model";
import type { GenerationProfile } from "./difficulty";
import { R47_ENGINE, R47_RULESET, R47_SEARCH } from "./r47/spec";
import { R47C_ENGINE, R47C_RULESET } from "./r47/spec-c";
import { R48_BUILD_REGISTRY, R48_CATALOGUE, R48_RULESET, R48R_RULESET, isMathRuleset } from "./r48/registry";
export { R47_RULESET } from "./r47/spec";
export { R47C_RULESET } from "./r47/spec-c";
export { R48_RULESET, R48R_RULESET } from "./r48/registry";

export const LEGACY_ROGUE_RULESET = "rogue-v1-r3.2.2-1";
export const ROGUE_RULESET = "rogue-v1-r4.2-1";
// Both contracts retain these numerical rules. Only generation changes in R4.2.
// Future default changes must not rewrite either historical contract.
const CONTRACT_CONFIG: Config = {
  lives: 3,
  hints: 3,
  ordinaryPerAct: 3,
  bossPhases: [2, 2, 3],
  seconds: [95, 105, 115, 125, 135],
  minimumSeconds: 60,
  maximumSeconds: 180,
  maxLengthInflation: 2,
  minimumTargets: 2,
  scoreBase: 100,
  bossRewards: [150, 250, 500],
  hintPenalty: 0.15,
  scoreBounds: [0.5, 2.5],
  search: {
    maxOperands: 6,
    magnitude: 500,
    maxTarget: 150,
    maxStates: 350000,
  },
  rules: {
    numbers: [3, 5, 7],
    operations: ["+", "-", "*"],
    minimumOccurrences: {},
    requireSubtraction: false,
    maxMultiplications: null,
  },
};
export function supportedRuleset(value: unknown): value is string {
  return value === LEGACY_ROGUE_RULESET || value === ROGUE_RULESET || isCatalogueRuleset(value);
}

export function isCatalogueRuleset(value: unknown): boolean {
  return value === R47_RULESET || value === R47C_RULESET || isMathRuleset(value);
}

export function playtestRuleset(flag: unknown): string | undefined {
  if (flag === "r4.8b-r") return R48R_RULESET;
  if (flag === "r4.8b") return R48_RULESET;
  if (flag === "r4.7c") return R47C_RULESET;
  if (flag === "r4.7") return R47_RULESET;
  return undefined;
}

export function rulesContract(ruleset: string): {
  generation: GenerationProfile | "r4.7";
  config: Config;
} {
  if (!supportedRuleset(ruleset)) throw new Error("unsupported-ruleset");
  const config = JSON.parse(JSON.stringify(CONTRACT_CONFIG)) as Config;
  if (isCatalogueRuleset(ruleset)) {
    config.search = { ...R47_SEARCH };
    const engine = isMathRuleset(ruleset) ? R48_CATALOGUE : ruleset === R47C_RULESET ? R47C_ENGINE : R47_ENGINE;
    config.r47 = { engine, bossHintRecharge: true, progressiveHints: true };
    if (isMathRuleset(ruleset)) config.r48 = { registry: R48_BUILD_REGISTRY, buildId: null, selectedAt: null };
    if (ruleset === R48R_RULESET) {
      config.hintEconomy = { capacity: 5, recharge: 2 };
      config.rotateBuildOffers = true;
    }
    return { generation: "r4.7", config };
  }
  return {
    generation: ruleset === LEGACY_ROGUE_RULESET ? "legacy" : "r4.2",
    config,
  };
}
