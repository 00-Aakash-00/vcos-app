"use client";

import { useCallback } from "react";

// Let an overlay portalled to <body> scroll while a vaul/Radix modal is open beneath it.
//
// vaul's Drawer.Root defaults to modal=true, so Radix renders its content inside
// <RemoveScroll allowPinchZoom shards={[contentRef]}>. react-remove-scroll then puts a
// non-passive 'wheel' + 'touchmove' listener on `document`, and for any event whose target
// is outside the lock node AND outside those shards it calls preventDefault(). An overlay
// portalled to <body> is outside both, so every wheel event over it was cancelled: the
// Flow drawer's email modal had 1166px of content in an 813px box that would not move.
// (Layout was fine the whole time — scrollTop set from script worked; only the input was
// being eaten. This is the same isolation that made those overlays click-dead.)
//
// The library's own escape hatch is the `shards` prop, which we cannot reach from outside
// Radix. But its listener sits on `document` in the BUBBLE phase, so stopping the event at
// the overlay root means it never arrives. stopPropagation does not cancel the default
// action, so native scrolling still happens.
//
// Must be a native listener, not React's onWheel: this app hydrates into `document`
// (App Router), so React's delegated listener is on `document` too, and stopPropagation
// between two listeners on the SAME node does not stop the sibling.
//
// Returned as a ref CALLBACK, not a ref object, because these overlays return null while
// closed. A useEffect keyed on a ref object runs once on mount, when the node does not
// exist yet, and never again — the listener would never be attached. A callback ref fires
// exactly when the node enters and leaves the DOM, which is the lifetime we want, and its
// identity is stable so React does not detach it on every render.
export function useScrollLockEscape() {
  return useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const stop = (e: Event) => e.stopPropagation();
    node.addEventListener("wheel", stop, { passive: false });
    node.addEventListener("touchmove", stop, { passive: false });
    return () => {
      node.removeEventListener("wheel", stop);
      node.removeEventListener("touchmove", stop);
    };
  }, []);
}
