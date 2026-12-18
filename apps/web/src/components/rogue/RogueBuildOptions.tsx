import { buildTransitionLabels } from "@shortest/engine/rogue-v1/controller";
import type { RogueView } from "@shortest/engine/rogue-v1/controller";
import { Button } from "../ui";

export function RogueBuildOptions({ view, disabled, choose }: {
  view: RogueView;
  disabled: boolean;
  choose: (id: string) => void;
}) {
  return (
    <section className="rogue-rewards" aria-labelledby="rogue-title">
      <span className="rogue-kicker">
        {view.phase.survival ? `Survie · rencontre ${view.phase.survival}` : `Acte ${view.phase.act}`}
      </span>
      <h1 id="rogue-title" tabIndex={-1}>Choisir un contrat</h1>
      <p>Les règles du contrat s’appliquent jusqu’au prochain choix. Le chronomètre est en pause.</p>
      <div className="rogue-offers rogue-build-options">
        {view.buildOptions?.map((option) => (
          <article className="rogue-card rogue-card-durable" key={option.id}>
            <p className="rogue-eyebrow">{option.family} · {buildTransitionLabels[option.transition]}</p>
            <h2>{option.name}</h2>
            <ul className="rogue-constraints">
              {option.rules.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
            <p className="rogue-footnote">Exemple · <strong>{option.example} = {option.target}</strong></p>
            <Button variant="primary" disabled={disabled} onClick={() => choose(option.id)}
              aria-label={`Choisir ${option.name}`}>
              {buildTransitionLabels[option.transition]}
            </Button>
          </article>
        ))}
      </div>
    </section>
  );
}
