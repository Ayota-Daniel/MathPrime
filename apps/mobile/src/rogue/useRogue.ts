import * as Crypto from "expo-crypto";
import { developmentStorage, r47PlaytestStorage, r48PlaytestStorage } from "@shortest/engine/rogue-v1/storage";
import { playtestRuleset, R47C_RULESET, R48_RULESET, R48R_RULESET } from "@shortest/engine/rogue-v1/persistence";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { RogueController } from "@shortest/engine/rogue-v1/controller";
import type { RogueAction } from "@shortest/engine/rogue-v1/controller";
import { rogueSoundCue } from "@shortest/engine/sound";
import { createNativeRogueStorage } from "./adapter";
import { audio } from "../audio";

const adapter = createNativeRogueStorage(AsyncStorage);
const playtest = playtestRuleset(process.env.EXPO_PUBLIC_ROGUE_PLAYTEST);
const storage = playtest === R48_RULESET || playtest === R48R_RULESET ? r48PlaytestStorage(adapter, playtest)
  : playtest ? r47PlaytestStorage(adapter, playtest === R47C_RULESET)
    : __DEV__ ? developmentStorage(adapter) : adapter;
export function useRogue() {
  const [controller] = useState(
    () =>
      new RogueController(
        {
          now: () =>
            (
              globalThis as unknown as { performance: { now(): number } }
            ).performance.now(),
          schedule: (callback, ms) => setTimeout(callback, ms),
          cancel: (handle) =>
            clearTimeout(handle as ReturnType<typeof setTimeout>),
        },
        storage,
        { newId: () => Crypto.randomUUID() },
        !playtest && __DEV__ ? undefined : () => Crypto.getRandomValues(new Uint32Array(1))[0],
        playtest,
      ),
  );
  const view = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locked = useRef(false);
  useEffect(() => {
    controller.attach();
    void controller.hydrate();
    const timer = setInterval(controller.refresh, 250);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void controller.wake();
      else controller.suspend();
    });
    return () => {
      clearInterval(timer);
      listener.remove();
      controller.dispose();
    };
  }, [controller]);
  useEffect(() => {
    // Sons Rogue : déduits du changement de vue, sans toucher au contrôleur.
    let previous = controller.getSnapshot();
    return controller.subscribe(() => {
      const next = controller.getSnapshot();
      const cue = rogueSoundCue(previous, next);
      previous = next;
      if (cue) void audio.play(cue);
    });
  }, [controller]);
  async function send(action: RogueAction) {
    if (locked.current || !view.hydrated) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const confirmedReplacement = action.type === "new" && action.replace;
      const revision =
        action.type === "abandon" || confirmedReplacement
          ? controller.getSnapshot().revision
          : view.revision;
      await controller.dispatch(action, revision);
    } catch {
      setError(
        "Cette action a échoué. Réessayez ou revenez au menu pour reprendre la sauvegarde.",
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return { view, controller, busy, error, send };
}
