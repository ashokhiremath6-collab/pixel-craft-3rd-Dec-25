import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/hooks/useAuth";

const CHANGE_EVENT = "pixelcraft:feature-hints-changed";

export function getFeatureHintsStorageKey(userId?: string | null): string {
  return `pixelcraft_feature_hints_${userId || "anon"}`;
}

export function readFeatureHintsPreference(userId?: string | null): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(getFeatureHintsStorageKey(userId));
    if (raw === null) return true; // Default ON for new users
    return raw !== "false";
  } catch {
    return true;
  }
}

export function writeFeatureHintsPreference(enabled: boolean, userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(getFeatureHintsStorageKey(userId), enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { enabled, userId: userId || "anon" } }));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function useIsTouchDevice(): boolean {
  const [isTouch, setIsTouch] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(hover: none), (pointer: coarse)");
    const update = () => setIsTouch(mq.matches);
    update();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    return undefined;
  }, []);

  return isTouch;
}

export function useFeatureHints(overrideUserId?: string | null) {
  const { user } = useAuth();
  const userId = overrideUserId !== undefined ? overrideUserId : ((user as any)?.id as string | undefined);

  const [enabled, setEnabledState] = useState<boolean>(() => readFeatureHintsPreference(userId));

  useEffect(() => {
    setEnabledState(readFeatureHintsPreference(userId));
  }, [userId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = getFeatureHintsStorageKey(userId);

    const onCustomChange = () => {
      setEnabledState(readFeatureHintsPreference(userId));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) {
        setEnabledState(readFeatureHintsPreference(userId));
      }
    };

    window.addEventListener(CHANGE_EVENT, onCustomChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onCustomChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [userId]);

  const setEnabled = useCallback(
    (next: boolean) => {
      setEnabledState(next);
      writeFeatureHintsPreference(next, userId);
    },
    [userId],
  );

  const toggle = useCallback(() => {
    setEnabled(!enabled);
  }, [enabled, setEnabled]);

  return { enabled, setEnabled, toggle };
}
