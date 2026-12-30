import React, {useLayoutEffect, useRef} from "react";
import {createPortal} from "react-dom";

const inset = 12;
const gap = 16;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

function position(card, rect, width, height, dock, topEdge, preferAbove) {
  card.style.removeProperty("max-height");
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  if (!rect || (dock && rect.bottom + gap + h + inset <= height)) {
    card.style.left = Math.max(inset, width - inset - w) + "px";
    card.style.top = Math.max(inset, height - inset - h) + "px";
    delete card.dataset.side;
    return;
  }

  const midX = (rect.left + rect.right) / 2;
  const midY = (rect.top + rect.bottom) / 2;
  const centeredX = clamp(midX - w / 2, inset, width - w - inset);
  const centeredY = clamp(midY - h / 2, inset, height - h - inset);
  const candidates = [
    {side:"right", left:rect.right + gap, top:centeredY, room:width - rect.right - gap - inset, size:w},
    {side:"bottom", left:centeredX, top:rect.bottom + gap, room:height - rect.bottom - gap - inset, size:h},
    {side:"top", left:centeredX, top:rect.top - gap - h, room:rect.top - gap - inset, size:h},
    {side:"left", left:rect.left - gap - w, top:centeredY, room:rect.left - gap - inset, size:w},
  ];
  const [bottom, topSide] = candidates.slice(1, 3);
  const fits = item => item.room >= item.size &&
    (item.side!=="top" || item.top>=topEdge+inset);
  const fit = preferAbove && fits(topSide) ? topSide : candidates.find(fits);
  const vertical = bottom.room >= topSide.room ? bottom : topSide;
  const best = fit ?? vertical;
  if (!fit && vertical.room >= 120) card.style.maxHeight = vertical.room + "px";
  const cardHeight = card.offsetHeight;
  const left = clamp(best.left, inset, width - w - inset);
  const top = clamp(best.side === "top" ? rect.top - gap - cardHeight : best.top, inset, height - cardHeight - inset);
  card.style.left = left + "px";
  card.style.top = top + "px";
  if (fit) {
    card.dataset.side = fit.side;
    const verticalPointer = fit.side === "top" || fit.side === "bottom";
    card.style.setProperty("--coach-pointer", clamp(verticalPointer ? midX - left : midY - top, 15, (verticalPointer ? w : h) - 15) + "px");
  } else {
    delete card.dataset.side;
  }
}

function visible(element) {
  return element.getClientRects().length && !element.closest("[hidden], [inert]");
}

export default function CoachMark({root, host, selector, stepKey, scrollTarget, library, minimized, dock, children}) {
  const layer = useRef(null);
  const card = useRef(null);
  const spotlight = useRef(null);

  useLayoutEffect(() => {
    layer.current.showPopover?.();
  }, [host]);

  useLayoutEffect(() => {
    const overlay = layer.current;
    card.current.scrollTop = 0;
    const bubble = card.current;
    const ring = spotlight.current;
    let frame;
    let target;
    let savedDescription;
    let broughtIntoView = null;
    const viewport = window.visualViewport;
    const resize = new ResizeObserver(schedule);
    function releaseTarget() {
      if (!target) return;
      resize.unobserve(target);
      if (savedDescription == null) target.removeAttribute("aria-describedby");
      else target.setAttribute("aria-describedby", savedDescription);
    }
    function place() {
      const modal = document.querySelector("dialog[open]:not(#mobile-navigation)");
      overlay.toggleAttribute("data-paused", !!modal);
      if (modal) {
        releaseTarget();
        target = null;
        return;
      }
      const field = selector && selector.split(" || ").reduce((found, query) =>
        found || [...(host ?? root).querySelectorAll(query)].find(visible), null);
      if (field !== target) {
        releaseTarget();
        target = field;
        if (target) {
          savedDescription = target.getAttribute("aria-describedby");
          const description = ["getting-started-title", "getting-started-instruction", savedDescription].filter(Boolean).join(" ");
          target.setAttribute("aria-describedby", description);
          resize.observe(target);
        }
      }

      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      const phoneHeader = root.querySelector(".mobile-bar")?.getBoundingClientRect().bottom || 0;
      let rect = target?.getBoundingClientRect();
      const menuHeader = host?.querySelector("header")?.getBoundingClientRect().bottom || 0;
      const topEdge = host ? menuHeader : target?.closest("main") ? phoneHeader : 0;
      if (rect && scrollTarget && broughtIntoView !== target) {
        broughtIntoView = target;
        if (dock && rect.bottom > height - bubble.offsetHeight - gap - inset - 80) {
          // Keep the roster controls and the first result above the guide.
          window.scrollBy({top:rect.top - Math.max(topEdge + inset,height - bubble.offsetHeight - rect.height - 110),behavior:"instant"});
        } else if (rect.top < topEdge + inset || rect.bottom > height - inset || rect.left < 0 || rect.right > width) {
          target.scrollIntoView({block:"center", inline:"nearest", behavior:"instant"});
        }
        rect = target.getBoundingClientRect();
      }
      if (rect && (rect.top < topEdge || rect.bottom > height || rect.left < 0 || rect.right > width)) rect = null;
      ring.hidden = !rect;
      if (rect) {
        Object.assign(ring.style, {left:rect.left + "px", top:rect.top + "px", width:rect.width + "px", height:rect.height + "px"});
      }
      if (library && width <= 640) {
        // Anchor the search above its results. Only the results should scroll
        // when the keyboard opens or filtering changes the number of matches.
        const visible = Math.min(height, viewport?.height ?? height);
        const top = inset + (visible > 300 ? root.querySelector(".mobile-bar")?.offsetHeight || 0 : 0);
        bubble.style.setProperty("--guide-room", Math.max(0, visible - top - inset) + "px");
        bubble.style.left = inset + "px";
        bubble.style.top = top - overlay.getBoundingClientRect().top + "px";
        bubble.style.removeProperty("max-height");
        delete bubble.dataset.side;
        return;
      }
      // Leave Submit below the reason visible when resuming the excusal guide.
      position(bubble, rect, width, height, dock, topEdge, width <= 640 && target?.matches(".cadet-compose textarea"));
      // Keep Resume guide out of the keyboard's translucent accessory bar.
      if (minimized && viewport && viewport.height < height && document.activeElement?.matches("input, textarea")
          && bubble.getBoundingClientRect().bottom > viewport.height) {
        overlay.setAttribute("data-paused", "");
      }
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }
    const changes = new MutationObserver(records => {
      if (records.some(record => !overlay.contains(record.target))) schedule();
    });
    changes.observe(document.body, {subtree:true, childList:true, attributes:true, attributeFilter:["open", "hidden", "inert"]});
    resize.observe(bubble);
    window.addEventListener("resize", schedule);
    if (library || minimized) {
      viewport?.addEventListener("resize", schedule);
      viewport?.addEventListener("scroll", schedule);
    }
    window.addEventListener("scroll", schedule, {capture:true, passive:true});
    place();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      releaseTarget();
      resize.disconnect();
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [root, host, selector, stepKey, scrollTarget, dock, library, minimized]);

  const overlay = <div className="coach-layer" ref={layer} popover="manual">
    <div className="coach-spotlight" ref={spotlight} hidden aria-hidden="true"/>
    <section className={"getting-started guide-panel"+(dock ? " guide-docked" : "")+(library ? " guide-library" : minimized ? " guide-minimized" : "")} ref={card} aria-labelledby={minimized ? undefined : "getting-started-title"}>{children}</section>
  </div>;
  return host ? createPortal(overlay, host) : overlay;
}
