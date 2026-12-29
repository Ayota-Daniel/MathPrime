import { developmentStorage, r47PlaytestStorage, r48PlaytestStorage } from "@shortest/engine/rogue-v1/storage";
import { playtestRuleset, R47C_RULESET, R48_RULESET, R48R_RULESET } from "@shortest/engine/rogue-v1/persistence";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { RogueWebController } from "./controller";
import type { WebAction } from "./controller";
import { rogueWebStorage } from "./storage";
import { rogueSoundCue } from "@shortest/engine/sound";
import { audio } from "../lib/audio";

export function useRogueSession() {
  const playtest = playtestRuleset(import.meta.env.VITE_ROGUE_PLAYTEST);
  const storage = playtest === R48_RULESET || playtest === R48R_RULESET ? r48PlaytestStorage(rogueWebStorage, playtest)
    : playtest ? r47PlaytestStorage(rogueWebStorage, playtest === R47C_RULESET)
      : import.meta.env?.DEV ? developmentStorage(rogueWebStorage) : rogueWebStorage;
  const [controller] = useState(
    () =>
      new RogueWebController(
        {
          now: () => performance.now(),
          schedule: (callback, milliseconds) =>
            window.setTimeout(callback, milliseconds),
          cancel: (handle) => window.clearTimeout(handle as number),
        },
        storage,
        { newId: () => crypto.randomUUID() },
        !playtest && import.meta.env?.DEV ? undefined : () => crypto.getRandomValues(new Uint32Array(1))[0],
        playtest,
      ),
  );
  const view = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const pending = useRef<number | undefined>(undefined);
  useEffect(() => {
    controller.attach();
    void controller.hydrate();
    const interval = window.setInterval(controller.refresh, 250);
    const visibility = () => {
      if (document.hidden) controller.suspend();
      else void controller.wake();
    };
    const focus = () => {
      void controller.wake();
    };
    const pageHide = () => controller.suspend();
    window.addEventListener("focus", focus);
    window.addEventListener("blur", controller.suspend);
    window.addEventListener("pagehide", pageHide);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(pending.current);
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", controller.suspend);
      window.removeEventListener("pagehide", pageHide);
      document.removeEventListener("visibilitychange", visibility);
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
      if (cue) audio.play(cue);
    });
  }, [controller]);
  function send(action: WebAction) {
    if (busyRef.current || !view.hydrated) return;
    setError("");
    busyRef.current = true;
    setBusy(true);
    const revision = view.revision;
    // Let the browser paint the disabled/loading state before bounded generation/draft searches.
    pending.current = window.setTimeout(async () => {
      try {
        await controller.dispatch(action, revision);
      } catch {
        setError(
          "Cette action a rencontré une erreur. Abandonnez puis relancez une run si le problème persiste.",
        );
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    }, 20);
  }
  return { view, busy, send, controller, error };
}
