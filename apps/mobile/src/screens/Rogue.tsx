import { useEffect, useRef, useState } from "react";
import type { ComponentRef } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Share,
  Text,
  View,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { Backdrop } from "../components/GameScreen";
import { StatusBar } from "expo-status-bar";
import { rogue } from "@shortest/tokens";
import { RC } from "../theme";
import { RogueDetails } from "../rogue/Details";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStack } from "../../App";
import type { RogueAction, RogueView } from "@shortest/engine/rogue-v1/controller";
import { Button, ConfirmDialog, Counters, Segments } from "../rogue/ui";
import { useRogue } from "../rogue/useRogue";
import {
  NativeHome,
  NativePuzzle,
  NativeResult,
  NativeRewards,
  NativeVictory,
  NativeSummary,
  NativeBuild,
} from "../rogue/Panels";
import { NativeExtras, NativeDiagnostics } from "../rogue/Extras";
import { s } from "../rogue/styles";
import { NativePlaytestExport } from "../rogue/PlaytestExport";
import { NativeBuildOptions } from "../rogue/BuildOptions";

type Confirm = {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
};

/** Position dans l'acte, pour la barre de segments. */
function stageProgress(view: RogueView) {
  const { act, boss, index, survival } = view.phase;
  if (survival) return { done: 0, total: 0, label: `Survie · rencontre ${survival}` };
  const total = index + (view.encountersRemaining ?? 1);
  return boss
    ? { done: index, total, label: `Acte ${act} · boss, phase ${index + 1}/${total}` }
    : { done: index, total: total + 1, label: `Acte ${act} · puzzle ${index + 1}/${total}` };
}

export function Rogue({
  navigation,
}: NativeStackScreenProps<RootStack, "Rogue">) {
  const { view, controller, busy, error, send: perform } = useRogue();
  const [details, setDetails] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const playing = view.screen === "playing";
  const inRun = view.screen !== "home";

  const { height, width, fontScale } = useWindowDimensions();
  const comfortable = height >= rogue.roomyHeight;
  const compactProgress = playing && width / fontScale < 340;
  const content = useRef<ComponentRef<typeof ScrollView>>(null);
  const current = useRef({ busy, view });
  current.current = { busy, view };
  const disabled = busy || !view.hydrated || Boolean(view.storageError);
  async function replaceRun(value?: number) {
    await perform({ type: "new", seed: value, replace: true });
  }
  function send(action: RogueAction) {
    if (action.type === "new" && disabled) return;
    if (action.type === "new" && view.replacement) {
      setConfirm({
        title: "Remplacer la session ?",
        message: view.replacement === "unreadable"
          ? "Cette sauvegarde est illisible ou incompatible. La remplacer effacera cette session. Les archives restent disponibles."
          : "La run actuelle sera archivée avant son remplacement. Une partie inachevée sera marquée interrompue.",
        confirmLabel: "Remplacer",
        danger: true,
        onConfirm: () => {
          void replaceRun(action.seed);
        },
      });
    } else void perform(action);
  }
  function abandon() {
    const ask = () =>
      setConfirm({
        title: "Abandonner cette run ?",
        message:
          "Le bilan sera conservé, mais la partie ne pourra plus être reprise.",
        confirmLabel: "Abandonner",
        cancelLabel: "Continuer",
        danger: true,
        onConfirm: () => {
          void perform({ type: "abandon" });
        },
      });
    // Depuis la fenêtre Détails : la fermer d'abord (iOS ne superpose pas deux modales).
    if (details) {
      setDetails(false);
      setTimeout(ask, Platform.OS === "ios" ? 350 : 0);
    } else ask();
  }
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => listener.remove();
  }, [controller, navigation]);
  function back() {
    if (current.current.busy) return;
    if (!controller.isActive()) {
      navigation.goBack();
      return;
    }
    setConfirm({
      title: "Revenir au menu ?",
      message: current.current.view.storageError
        ? "Seul un état déjà enregistré pourra être repris. L’action en erreur ne peut pas être garantie."
        : "Votre progression est sauvegardée. Le temps continue pendant un puzzle, y compris hors de l’application.",
      confirmLabel: "Menu",
      onConfirm: () => {
        controller.suspend();
        navigation.goBack();
      },
    });
  }
  async function shareDiagnostics() {
    const report = controller.exportRuntimeDiagnostics();
    if (!report) return;
    const message = JSON.stringify(report);
    console.info(`R47_DIAGNOSTICS ${message}`);
    await Share.share({ message });
  }
  useEffect(() => {
    setDetails(false);
    if (view.screen === "playing") return;
    Keyboard.dismiss();
    const frame = requestAnimationFrame(() => {
      content.current?.scrollTo({ y: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [view.screen, view.stage]);
  const feedback = (
    <>
      {(!view.hydrated || busy) && (
        <ActivityIndicator
          color={RC.gold}
          accessibilityLabel="Chargement de la session"
        />
      )}
      {(error ||
        view.storageError ||
        (view.message && !view.diagnostics.length)) && (
        <Text accessibilityRole="alert" style={s.error}>
          {error || view.storageError || view.message}
        </Text>
      )}
      {view.storageError && (
        <Button
          label="Réessayer la sauvegarde"
          onPress={() => {
            void perform({ type: "retry" });
          }}
          disabled={busy}
        />
      )}
      <NativeDiagnostics errors={view.diagnostics} />
      {view.storageNotice && (
        <Text style={s.note}>{view.storageNotice}</Text>
      )}
    </>
  );
  return (
    <SafeAreaView style={[s.safe, inRun && s.night]} edges={["top", "bottom"]}>
      <Backdrop dark={inRun} />
      <StatusBar style={inRun ? "light" : "dark"} />
      <View style={[s.header, playing && { paddingTop: 4 }]}>
        <Text accessibilityRole="header" style={[s.brand, inRun && s.onNight, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit>
          {view.playtestR48R ? "Rogue · R4.8B-R" : view.playtestR48 ? "Rogue · R4.8B" : view.playtestR47 ? "Rogue · R4.7" : playing ? "Rogue" : "MathPrime · Rogue"}
        </Text>
        {playing && (
          <Button label="Détails" compact onPress={() => setDetails(true)} />
        )}
        <View style={{ minWidth: 64 }}>
          <Button label="Menu" compact onPress={back} disabled={busy} />
        </View>
      </View>
      {view.screen !== "home" && (
        <View style={[s.hud, playing && s.compactHud, { gap: comfortable ? 12 : 4 }]}>
          <Counters lives={view.lives} compact={playing} hints={view.hints} capacity={view.hintCapacity} score={view.score} />
          <View style={s.between}>
            <View style={{ flex: 1 }}>
              <Segments {...stageProgress(view)} compact={compactProgress} />
            </View>
            <Text style={s.caption} accessibilityLabel={`${view.successes}/${view.total} réussites`}>
              {view.successes}/{view.total}{!compactProgress && " réussites"}
            </Text>
          </View>
          {!playing && (
            <Text style={s.timer}>
              {view.officialVictory
                ? "Victoire officielle acquise"
                : "Chronomètre en pause"}
            </Text>
          )}
        </View>
      )}
      {playing && view.puzzle ? (
        <View style={[s.compactContent, { flex: 1 }]}>
          <NativePuzzle
            view={view}
            disabled={disabled}
            send={send}
            feedback={feedback}
            onHint={() => send({ type: "hint" })}
          />
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <ScrollView
            ref={content}
            showsVerticalScrollIndicator={false}
            removeClippedSubviews={false}
            keyboardShouldPersistTaps="always"
            keyboardDismissMode="none"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={s.content}
          >
            {feedback}
            {view.screen === "home" && view.hydrated && (
              <>
                <NativeExtras
                  entries={view.history}
                  disabled={disabled}
                  onDelete={(id) => send({ type: "delete-archive", id })}
                />
                <NativeHome view={view} disabled={disabled} send={send} />
              </>
            )}
            {view.screen === "preparation" && view.puzzle && (
              <NativePuzzle
                view={view}
                disabled={disabled}
                send={send}
                onHint={() => send({ type: "hint" })}
              />
            )}
            {view.screen === "result" && (
              <NativeResult view={view} disabled={disabled} send={send} />
            )}
            {view.screen === "reward" && (
              <NativeRewards view={view} disabled={disabled} send={send} />
            )}
            {view.screen === "build-choice" && (
              <NativeBuildOptions view={view} disabled={disabled} choose={(id) => send({ type: "choose-build", id })} />
            )}
            {view.screen === "victory" && (
              <NativeVictory view={view} disabled={disabled} send={send} />
            )}
            {view.screen === "ended" && (
              <NativeSummary
                view={view}
                disabled={disabled}
                send={send}
                onMenu={back}
              />
            )}
            {__DEV__ && view.hasSaved && ["home", "ended"].includes(view.screen) && (
              <NativePlaytestExport
                report={controller.exportPlaytest}
                disabled={disabled}
              />
            )}
            {view.screen !== "home" && !playing && (
              <NativeBuild view={view} disabled={disabled} send={send} />
            )}
            {view.playtestR47 && inRun && !playing && view.screen !== "build-choice" && (
              <Button label={view.playtestR48R ? "Partager les mesures R4.8B-R" : view.playtestR48 ? "Partager les mesures R4.8B" : "Partager les mesures R4.7"}
                onPress={() => void shareDiagnostics()} disabled={disabled} />
            )}
            {controller.isActive() && !playing && (
              <Button
                label="Abandonner la run"
                variant="danger"
                disabled={busy}
                onPress={abandon}
              />
            )}
            {!playing && (
              <Text
                style={[s.caption, !inRun && { color: RC.mutedLight }]}
              >
                Sauvegarde locale · Aucun classement Rogue · Temps hors
                application compté pendant le puzzle
              </Text>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}
      <RogueDetails
        visible={details}
        close={() => setDetails(false)}
        view={view}
        disabled={disabled}
        send={send}
        abandon={abandon}
      />
      <ConfirmDialog
        visible={confirm !== null}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        confirmLabel={confirm?.confirmLabel ?? ""}
        cancelLabel={confirm?.cancelLabel}
        danger={confirm?.danger}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm?.onConfirm;
          setConfirm(null);
          action?.();
        }}
      />
    </SafeAreaView>
  );
}
