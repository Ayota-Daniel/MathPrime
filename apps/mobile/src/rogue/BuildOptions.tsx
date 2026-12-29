import { Text, View } from "react-native";
import { buildTransitionLabels } from "@shortest/engine/rogue-v1/controller";
import type { RogueView } from "@shortest/engine/rogue-v1/controller";
import { Button } from "./ui";
import { s } from "./styles";

export function NativeBuildOptions({ view, disabled, choose }: {
  view: RogueView;
  disabled: boolean;
  choose: (id: string) => void;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Text style={s.kicker}>
        {view.phase.survival ? `Survie · rencontre ${view.phase.survival}` : `Acte ${view.phase.act}`}
      </Text>
      <Text accessibilityRole="header" style={s.title}>Choisir un contrat</Text>
      <Text style={s.caption}>Les règles du contrat s’appliquent jusqu’au prochain choix. Le chronomètre est en pause.</Text>
      {view.buildOptions?.map((option) => (
        <View key={option.id} style={s.offer}>
          <Text style={s.caption}>{option.family} · {buildTransitionLabels[option.transition]}</Text>
          <Text style={s.offerTitle}>{option.name}</Text>
          {option.rules.map((rule) => <Text style={s.rule} key={rule}>{rule}</Text>)}
          <Text style={s.caption}>Exemple · {option.example} = {option.target}</Text>
          <Button variant="primary" label={buildTransitionLabels[option.transition]}
            accessibilityLabel={`Choisir ${option.name}`} disabled={disabled} onPress={() => choose(option.id)} />
        </View>
      ))}
    </View>
  );
}
