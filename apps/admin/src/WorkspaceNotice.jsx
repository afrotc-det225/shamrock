import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Info, X } from "lucide-react";

export function useWorkspaceNotice() {
  const [notice, setNotice] = useState(null);
  const show = useCallback((message, tone = "success") => {
    setNotice(message ? { message, tone } : null);
  }, []);
  return [notice, show];
}

export default function WorkspaceNotice({ notice, onClear }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!notice) {
      setHovered(false);
      setFocused(false);
      return;
    }
    if (notice.tone !== "success" || hovered || focused) return;
    const timer = window.setTimeout(onClear, 5500);
    return () => window.clearTimeout(timer);
  }, [notice, hovered, focused, onClear]);

  // Keep the live region mounted so assistive technology can announce the first save.
  const Icon = notice?.tone === "success" ? CircleCheck : Info;
  return createPortal(
    <div className="workspace-toast" data-tone={notice?.tone}
      onPointerEnter={event => setHovered(event.pointerType === "mouse")}
      onPointerLeave={() => setHovered(false)}>
      {notice && <Icon aria-hidden="true" size={18}/>}
      <span role="status" aria-atomic="true">{notice?.message}</span>
      {notice && <button type="button" aria-label="Dismiss notification"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        onClick={() => { setFocused(false); setHovered(false); onClear(); }}><X size={16} aria-hidden="true"/></button>}
    </div>, document.body
  );
}
