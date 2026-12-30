import {useCallback, useSyncExternalStore} from "react";

export function useMediaQuery(query) {
  const subscribe = useCallback(notify => {
    const media = matchMedia(query);
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
  }, [query]);
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false);
}

export function usePhone() {
  return useMediaQuery("(max-width: 640px)");
}
