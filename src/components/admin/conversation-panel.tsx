"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ConversationView } from "@/components/admin/contact-conversations";

// A contact's conversation beside the page's own content (the contract
// form), instead of over it. On wide screens it is docked: it stays in view
// while the page scrolls and can be enlarged to the full screen. Narrower,
// there is no room for both, so it covers the screen until closed.
//
// One element in every state, hidden rather than unmounted, so a half-written
// reply survives hiding, enlarging and resizing.

// Clear of the sticky top bar (3rem) with a little air, and the same below.
const TOP_GAP = 64;
const BOTTOM_GAP = 16;
const MIN_HEIGHT = 384;

export function ConversationPanel({
  contactId,
  contactName,
  eventId,
  visible,
  wide,
  engaged,
  onEngage,
  onClose,
}: {
  contactId: string;
  contactName: string | null;
  eventId: string;
  visible: boolean;
  wide: boolean;
  // The coordinator opened the panel or has used it. Until then it only
  // opened by itself, and the client's reply stays flagged as new.
  engaged: boolean;
  onEngage: () => void;
  onClose: () => void;
}) {
  const [enlarged, setEnlarged] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const docked = wide && !enlarged;

  // The panel starts below the page heading and sticks under the top bar
  // once scrolled, so its height follows its position; a fixed height would
  // leave the Reply button below the fold until then. The last height
  // is kept while hidden or enlarged: without one the thread would have
  // nothing to scroll for a moment and lose the reader's place.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !docked || !visible) return;
    const fit = () => {
      const top = Math.max(root.getBoundingClientRect().top, TOP_GAP);
      const height = Math.max(window.innerHeight - top - BOTTOM_GAP, MIN_HEIGHT);
      root.style.setProperty("--panel-height", `${height}px`);
    };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", fit);
    return () => {
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", fit);
    };
  }, [docked, visible]);

  useEffect(() => {
    if (docked || !visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (wide) setEnlarged(false);
      else onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [docked, visible, wide, onClose]);

  const engage = engaged ? undefined : onEngage;

  return (
    <aside
      aria-label="Conversation"
      className={
        !visible
          ? "hidden"
          : docked
            ? "sticky top-16 flex h-[var(--panel-height,24rem)] min-w-0 flex-col rounded-xl border border-slate-200 bg-white"
            : "fixed inset-0 z-50 flex flex-col bg-white"
      }
      onFocus={engage}
      onPointerDown={engage}
      onTouchMove={engage}
      onWheel={engage}
      ref={rootRef}
    >
      <ConversationView
        active={visible}
        contactId={contactId}
        contactName={contactName}
        docked={docked}
        eventId={eventId}
        onClose={() => {
          setEnlarged(false);
          onClose();
        }}
        onToggleSize={wide ? () => setEnlarged((value) => !value) : undefined}
        seen={engaged}
      />
    </aside>
  );
}
