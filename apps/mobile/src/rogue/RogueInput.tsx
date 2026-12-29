import { useEffect, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import {
  ScrollView,
  TextInput,
  Text,
  View,
  StyleSheet,
  Keyboard,
  useWindowDimensions,
} from "react-native";
import { rogue } from "@shortest/tokens";
import { RC, themed } from "../theme";
import { evaluate } from "@shortest/engine";
import type {
  RogueAction,
  RogueView,
} from "@shortest/engine/rogue-v1/controller";
import { Button, Tile } from "./ui";
import { s } from "./styles";
import { editExpression } from "@shortest/engine/rogue-v1";
import type { ExpressionAction, Rules } from "@shortest/engine/rogue-v1";
import { constraintStatus, MAX_ROGUE_EXPRESSION_LENGTH } from "@shortest/engine/rogue-v1/controller";

export function NativeExpressionInput({
  rules,
  busy,
  onSubmit,
  onEdit,
  practice = false,
  hintButton,
  feedback,
  target,
  encounter,
}: {
  rules: Rules;
  busy: boolean;
  onSubmit: (expression: string) => void;
  onEdit?: (expression: string) => void;
  practice?: boolean;
  hintButton?: ReactNode;
  feedback?: ReactNode;
  target?: ReactNode;
  encounter?: NonNullable<RogueView["puzzle"]>;
}) {
  const { height, fontScale } = useWindowDimensions();
  const comfortable = height >= rogue.roomyHeight;
  useEffect(() => {
    Keyboard.dismiss();
  }, []);
  const [text, setText] = useState("");
  const cursor = useRef({ start: 0, end: 0 });
  const [selection, setSelection] = useState<
    { start: number; end: number } | undefined
  >(undefined);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const normalized = text
    .replace(/\s/g, "")
    .replace(/×/g, "*")
    .replace(/−/g, "-");
  const value = /^[357](?:[+*\-][357])*$/.test(normalized)
    ? evaluate(normalized)
    : "—";
  function edit(action: ExpressionAction) {
    if (busy) return;
    const result = editExpression(
      text,
      cursor.current,
      action,
      rules.operations,
    );
    cursor.current = result.selection;
    setText(result.text);
    onEdit?.(result.text);
    setSelection(result.selection);
    input.current?.focus();
  }
  function rejectExternalEdit() {
    const preserved = { ...cursor.current };
    input.current?.setNativeProps({ text });
    Keyboard.dismiss();
    requestAnimationFrame(() => {
      cursor.current = preserved;
      setSelection(preserved);
      input.current?.focus();
    });
  }
  const inputContent = (
    <>
      {target}
      <TextInput
        ref={input}
        accessibilityLabel="Votre expression"
        value={text}
        multiline={false}
        maxFontSizeMultiplier={1.35}
        showSoftInputOnFocus={false}
        contextMenuHidden
        onChangeText={rejectExternalEdit}
        selection={selection}
        onSelectionChange={(event) => {
          cursor.current = event.nativeEvent.selection;
          setSelection(event.nativeEvent.selection);
        }}
        style={[styles.input, comfortable && { height: 60, fontSize: 30 }]}
        placeholder="3 + 5 × 7…"
        placeholderTextColor={RC.muted}
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={MAX_ROGUE_EXPRESSION_LENGTH}
        editable
        returnKeyType="done"
        blurOnSubmit={false}
        onSubmitEditing={() => {
          if (text && !busy) onSubmit(text);
        }}
      />
      <View style={[styles.between, { height: Math.max(44, 26 * fontScale + 10) }]}>
        <View style={styles.result}>
          <Text style={styles.muted} maxFontSizeMultiplier={1.25}>vaut</Text>
          <Text
            style={styles.value}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.65}
            maxFontSizeMultiplier={1.35}
            accessibilityLabel={`Résultat ${value}`}
          >
            {value}
          </Text>
        </View>
        <View style={styles.row}>
          {(
            [
              ["gauche", -1],
              ["droite", 1],
            ] as const
          ).map(([label, direction]) => (
            <Button
              compact
              key={label}
              label={direction < 0 ? "←" : "→"}
              wide
              accessibilityLabel={`Curseur à ${label}`}
              disabled={busy}
              onPress={() => {
                const position = Math.max(
                  0,
                  Math.min(
                    text.length,
                    (direction < 0 ? cursor.current.start : cursor.current.end) +
                      direction,
                  ),
                );
                cursor.current = { start: position, end: position };
                setSelection(cursor.current);
                input.current?.focus();
              }}
            />
          ))}
          <Button
            compact
            label="Sélect."
            accessibilityLabel="Sélectionner"
            disabled={busy || !text}
            onPress={() => {
              const start = Math.max(
                0,
                Math.min(
                  cursor.current.start,
                  cursor.current.end,
                  text.length - 1,
                ),
              );
              const end = Math.min(
                text.length,
                Math.max(
                  start + 1,
                  cursor.current.end +
                    (cursor.current.end > cursor.current.start ? 1 : 0),
                ),
              );
              cursor.current = { start, end };
              setSelection(cursor.current);
              input.current?.focus();
            }}
          />
        </View>
      </View>
      {practice && (
        <Text style={styles.muted}>
          Touchez le champ pour placer le curseur. Les flèches déplacent le
          curseur ; Sélectionner étend le segment à corriger.
        </Text>
      )}
      {encounter && (
        <>
          {feedback}
          {text.length >= MAX_ROGUE_EXPRESSION_LENGTH - 1 && (
            <Text accessibilityLiveRegion="polite" style={styles.muted}>
              Limite de saisie atteinte. Vous pouvez encore corriger ou valider votre expression.
            </Text>
          )}
          <View style={s.chips}>
            {encounter.constraints ? (
              constraintStatus(normalized, encounter.constraints, true).map(({ label, satisfied }) => (
                <RuleChip key={label} label={label} satisfied={satisfied} />
              ))
            ) : (
              <>
                <Text style={s.chip}>Sans parenthèses</Text>
                <Text style={s.chip}>× avant + et −</Text>
                {Object.entries(rules.minimumOccurrences).map(([digit, count]) => count > 0 && (
                  <RuleChip key={digit} label={`Nb ${digit} ≥ ${count}`} />
                ))}
                {rules.requireSubtraction && <RuleChip label="Soustraction requise" />}
                {rules.maxMultiplications !== null && <RuleChip label={`Nb × ≤ ${rules.maxMultiplications}`} />}
              </>
            )}
            {encounter.maximumOperands && <RuleChip label={`Max. ${encounter.maximumOperands} chiffres`} />}
            {encounter.minimumStars > 1 && <RuleChip label={`Minimum ${encounter.minimumStars} étoiles`} />}
          </View>
        </>
      )}
    </>
  );
  return (
    <View style={[{ gap: comfortable ? 10 : 6 }, encounter && styles.editor]}>
      {encounter ? (
        <ScrollView
          style={styles.rules}
          contentContainerStyle={[styles.ruleContent, { gap: comfortable ? 10 : 6 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
        >
          {inputContent}
        </ScrollView>
      ) : inputContent}
      <View
        collapsable={false}
        pointerEvents={busy ? "none" : "auto"}
        style={{ gap: comfortable ? 10 : 6 }}
      >
        <View style={styles.keys}>
          {rules.numbers.map((n) => (
            <Tile
              key={n}
              label={String(n)}
              disabled={busy}
              kind="num"
              onPress={() => edit({ type: "insert", token: String(n) })}
            />
          ))}
        </View>
        <View style={styles.keys}>
          {rules.operations.map((op) => (
            <Tile
              key={op}
              label={op === "*" ? "×" : op === "-" ? "−" : "+"}
              disabled={busy}
              kind="op"
              onPress={() => edit({ type: "insert", token: op })}
            />
          ))}
        </View>
      </View>
      <View style={styles.keys}>
        <View style={{ flex: 1 }}>
          <Button
            compact
            label="Effacer"
            sound="erase"
            disabled={busy || !text}
            onPress={() => edit({ type: "erase" })}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            label="Vider"
            sound="erase"
            disabled={busy || !text}
            onPress={() => edit({ type: "clear" })}
          />
        </View>
        {hintButton && <View style={{ flex: 1 }}>{hintButton}</View>}
      </View>
      <Button
        compact
        label="Valider"
        accessibilityLabel="Valider ma réponse"
        variant="primary"
        disabled={busy || !text}
        onPress={() => onSubmit(text)}
      />
    </View>
  );
}
function RuleChip({ label, satisfied = null }: { label: string; satisfied?: boolean | null }) {
  const state = satisfied === null ? "Indéterminé" : satisfied ? "Satisfait" : "Non satisfait";
  const color = satisfied === null ? RC.muted : satisfied ? RC.success : RC.warning;
  return (
    <View accessible accessibilityLabel={`${label} · ${state}`} style={[s.chip, s.ruleChip, { borderColor: color }]}>
      <Text style={[styles.marker, { color }]}>{satisfied === null ? "·" : satisfied ? "✓" : "○"}</Text>
      <Text style={styles.ruleLabel}>{label}</Text>
    </View>
  );
}

export function RogueInput({
  view,
  busy,
  send,
  onHint,
  feedback,
  target,
}: {
  view: RogueView;
  busy: boolean;
  send: (action: RogueAction) => void;
  onHint: () => void;
  feedback?: ReactNode;
  target?: ReactNode;
}) {
  return (
    <NativeExpressionInput
      rules={view.puzzle!.rules}
      encounter={view.puzzle!}
      target={target}
      busy={busy}
      feedback={
        <>
          {view.hintMessages.length > 0 && (
            <Text accessibilityLiveRegion="polite" style={styles.fragment}>
              {view.hintMessages[view.hintMessages.length - 1]}
            </Text>
          )}
          {feedback}
        </>
      }
      onSubmit={(expression) => send({ type: "submit", expression })}
      hintButton={
        <Button
          compact
          variant="hint"
          label={`Indice (${view.hints})`}
          accessibilityLabel={`Indice · ${view.hints} restant(s)`}
          accessibilityHint="Moins 15 % au score de ce puzzle ; le temps continue."
          disabled={busy || !view.canRevealHint}
          sound={null}
          onPress={onHint}
        />
      }
    />
  );
}
const styles = themed(() => StyleSheet.create({
  row: { flexDirection: "row", gap: 6 },
  keys: { flexDirection: "row", gap: 10 },
  between: { flexDirection: "row", alignItems: "center", gap: 8 },
  editor: { flex: 1 },
  result: { flex: 1, flexDirection: "row", alignItems: "center", gap: 5, height: 44 },
  value: { flex: 1, color: RC.ivory, fontFamily: rogue.font.display, fontSize: 20 },
  rules: { flex: 1 },
  ruleContent: { paddingVertical: 2 },
  marker: { width: 16, textAlign: "center", fontSize: 14, fontFamily: rogue.font.strong },
  ruleLabel: { flexShrink: 1, color: RC.ivory, fontSize: 13, fontFamily: rogue.font.strong },
  fragment: { color: RC.gold, fontSize: 15, fontFamily: rogue.font.strong },
  input: {
    borderBottomWidth: 3,
    borderColor: RC.coral,
    backgroundColor: RC.raised,
    borderRadius: rogue.radius.panel,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 26,
    height: 48,
    fontFamily: rogue.font.display,
    textAlign: "center",
    color: RC.ivory,
  },
  muted: {
    fontSize: 13.5,
    color: RC.muted,
    lineHeight: 19,
    fontFamily: rogue.font.body,
  },
}));
