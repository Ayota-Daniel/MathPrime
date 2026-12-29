import { random } from '../model';
import { mathCatalogueGates, mathCataloguePayload } from './catalogue-data';
import { mathPoolKey } from './catalogue-spec';
import { mathBuildById } from './registry';
import { buildChapter, buildWindow, encounterVariants, variantKeys } from './windows';
import type { BuildChapter } from './windows';
import type { Config, Phase } from '../model';

export type MathBuildTransition = 'start' | 'keep' | 'evolve' | 'replace';
export interface MathBuildOffer { id: string; transition: MathBuildTransition }

export function certifiedChoices(chapter: BuildChapter, previous: string | null): MathBuildOffer[] {
  const prior = previous ? mathBuildById.get(previous) : undefined;
  return mathCatalogueGates[chapter].map((id) => ({
    id, transition: !prior ? 'start' : id === previous ? 'keep'
      : prior.evolvesTo.includes(id) ? 'evolve' : 'replace',
  }));
}

export function mathBuildOffers(chapter: BuildChapter, previous: string | null, initialSeed: number, previousOffers?: readonly string[]) {
  const candidates = certifiedChoices(chapter, previous);
  let seed = initialSeed;
  for (let i = candidates.length - 1; i > 0; i--) {
    const [draw, next] = random(seed);
    seed = next;
    const j = Math.floor(draw * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  // The shuffled order breaks ties. Only the revised ruleset supplies offer history.
  if (previousOffers) {
    const recent = new Set(previousOffers);
    candidates.sort((a, b) => Number(recent.has(a.id)) - Number(recent.has(b.id)));
  }
  const selected: MathBuildOffer[] = [];
  const families = new Set<string>();
  const add = (offer: MathBuildOffer) => {
    selected.push(offer);
    families.add(mathBuildById.get(offer.id)!.family);
  };
  const keep = candidates.find(({ transition }) => transition === 'keep');
  if (keep) add(keep);
  const evolve = candidates.find(({ transition }) => transition === 'evolve');
  if (evolve) add(evolve);

  // The replacement remains a real alternative when keep and evolve share a family.
  for (const offer of candidates) {
    if (selected.length >= 3) break;
    if (!families.has(mathBuildById.get(offer.id)!.family)) add(offer);
  }
  for (const offer of candidates) {
    if (selected.length >= 3) break;
    if (!selected.includes(offer)) add(offer);
  }
  if (families.size < 2) throw new Error(`Insufficient build families: ${chapter}`);
  return { selected, seed };
}

export function mathPoolReference(config: Config, phase: Phase) {
  const id = config.r48?.buildId;
  if (!id || !mathCatalogueGates[buildChapter(phase)].includes(id)) return null;
  const window = buildWindow(phase);
  const variants = variantKeys(window).filter((variant) => mathCataloguePayload[mathPoolKey(id, window, variant)]);
  if (!variants.length) return null;
  const variant = variants[phase.index % variants.length];
  const key = mathPoolKey(id, window, variant);
  return { id, window, key, variant: encounterVariants[variant], raw: mathCataloguePayload[key] };
}
