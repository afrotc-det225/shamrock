import {useCallback, useEffect, useRef, useState} from "react";
import {mergeGuideProgress, unsavedGuideProgress} from "../guide-progress.mjs";
import {api} from "./api";

function readProgress(key) {
  try { return JSON.parse(localStorage.getItem(key)); }
  catch { return null; }
}

export function useGuideProgress(account, legacyAccount, remoteProgress) {
  const key = "shamrock.onboarding.v2." + (account || legacyAccount);
  const legacyKey = "shamrock.onboarding.v1." + legacyAccount;
  const [progress, setProgress] = useState(() =>
    mergeGuideProgress(remoteProgress, readProgress(key), readProgress(legacyKey)));
  const current = useRef(progress);
  const saved = useRef(remoteProgress || {});
  const persist = useCallback(changes => {
    const merged = mergeGuideProgress(current.current, readProgress(key), changes);
    current.current = merged;
    setProgress(merged);
    try { localStorage.setItem(key, JSON.stringify(merged)); } catch {}
  }, [key]);

  const sync = useCallback(async () => {
    if (!account) return;
    const changes = unsavedGuideProgress(current.current, saved.current);
    if (!Object.keys(changes).length) return;
    try {
      const result = await api("/guide-progress", {account, changes}, {keepalive:true});
      saved.current = mergeGuideProgress(saved.current, result.guideProgress);
      persist(saved.current);
    } catch {
      // The browser keeps the progress and retries when back online or on the next visit.
    }
  }, [account, persist]);

  useEffect(() => {
    void sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [sync]);

  const update = useCallback(changes => {
    persist(changes);
    void sync();
  }, [persist, sync]);
  return [progress, update];
}
