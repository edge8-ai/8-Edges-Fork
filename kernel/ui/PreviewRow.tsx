"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { DetailDrawer } from "./DetailDrawer";

// False on the server and while the page hydrates, true from then on.
const noSubscription = () => () => {};
const useHydrated = () => useSyncExternalStore(noSubscription, () => true, () => false);

// A clickable table row that opens the record in the side car (DetailDrawer).
// The whole row is the target — no per-cell links — but clicks on genuinely
// interactive elements inside the row (buttons, links, inputs) are left alone so
// inline actions still work. The drawer is portalled to <body> so it never nests
// invalid markup inside <table>.
export function PreviewRow({
  children,
  title,
  eyebrow,
  preview,
  className,
  drawerClassName,
  subhead,
  urlNames,
  onClosed,
}: {
  children: ReactNode; // the <td> cells for this row
  title: ReactNode;
  eyebrow?: ReactNode;
  preview: ReactNode; // drawer body
  className?: string;
  /** Extra class on the drawer, for a record that needs a wider one. */
  drawerClassName?: string;
  /** Pinned under the drawer's title (DetailDrawer's subhead). */
  subhead?: ReactNode;
  /**
   * For a page whose URL can name one record: whether it names this row's.
   * Turning "this" opens the drawer without a click; turning "other" closes it,
   * so an action that lands on another record never leaves two drawers stacked.
   * null (the URL names none) leaves the drawer as the reader has it.
   */
  urlNames?: "this" | "other" | null;
  onClosed?: () => void;
}) {
  const [open, setOpen] = useState(urlNames === "this");
  const row = useRef<HTMLTableRowElement>(null);
  // A row the URL opens is open from the first render, but the server has no
  // body to portal into and React cannot hydrate a portal, so the drawer waits.
  const hydrated = useHydrated();
  // Compared while rendering, not in an effect: a server action can redirect to
  // this same page with another record in the URL, and the row is not remounted.
  const [named, setNamed] = useState(urlNames);
  if (named !== urlNames) {
    setNamed(urlNames);
    if (urlNames) setOpen(urlNames === "this");
  }

  // The row itself carries role="button", so exclude it from the interactive-
  // element guard — closest() matches the element AND its ancestors, and a
  // guard that can match the row swallows every click (dead preview).
  function hitsInnerInteractive(e: { target: EventTarget; currentTarget: HTMLTableRowElement }) {
    const hit = (e.target as HTMLElement).closest("a,button,input,select,label,[role=button]");
    return !!hit && hit !== e.currentTarget;
  }

  function onClick(e: MouseEvent<HTMLTableRowElement>) {
    if (hitsInnerInteractive(e)) return;
    setOpen(true);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTableRowElement>) {
    if (e.key === "Enter" || e.key === " ") {
      if (hitsInnerInteractive(e)) return;
      e.preventDefault();
      setOpen(true);
    }
  }

  return (
    <>
      <tr
        ref={row}
        className={`is-clickable${className ? ` ${className}` : ""}`}
        onClick={onClick}
        onKeyDown={onKeyDown}
        tabIndex={0}
        role="button"
        aria-haspopup="dialog"
      >
        {children}
      </tr>
      {open &&
        hydrated &&
        createPortal(
          <DetailDrawer
            open
            onClose={() => {
              setOpen(false);
              onClosed?.();
            }}
            title={title}
            eyebrow={eyebrow}
            className={drawerClassName}
            subhead={subhead}
            // With no click there is no opener to go back to, so the row takes focus.
            restoreFocus={
              urlNames === undefined
                ? undefined
                : () => {
                    row.current?.focus();
                    return row.current !== null;
                  }
            }
          >
            {preview}
          </DetailDrawer>,
          document.body,
        )}
    </>
  );
}
