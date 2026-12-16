"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";

const OA_ID = "3174653150156349648";
const OA_PAGE = `https://zalo.me/${OA_ID}`;
const OA_IN_APP = `zalo://conversation?id=o${OA_ID}`;
/** How long the Zalo app gets to take over before we open the web page instead. */
const APP_LIMIT_MS = 2000;

const isPhone = () =>
  /iPhone|iPad|iPod|Android/.test(navigator.userAgent) ||
  /* iPads say they are Macs */ (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/**
 * Opens Nhà Chát's official Zalo account in the visitor's own Zalo app.
 * Phones: the plain zalo.me link already does it. Computers: zalo:// opens the Zalo app on the same chat;
 * if the window never loses focus, no app answered, so open the zalo.me page in a new tab.
 */
export function ZaloLink({ className, children }: { className: string; children: ReactNode }) {
  /* zalo:// goes through a hidden frame, so a computer without Zalo doesn't leave the page */
  const frame = useRef<HTMLIFrameElement>(null);
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), []);

  function openApp(e: MouseEvent) {
    if (isPhone()) return;
    e.preventDefault();
    cancel.current?.();
    const timer = setTimeout(() => {
      cancel.current?.();
      const tab = window.open(OA_PAGE);
      if (tab) tab.opener = null;
      else window.location.href = OA_PAGE;
    }, APP_LIMIT_MS);
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("blur", done);
    };
    cancel.current = done;
    window.addEventListener("blur", done);
    frame.current!.contentWindow!.location.href = OA_IN_APP;
  }

  return (
    <>
      <a className={className} href={OA_PAGE} target="_blank" rel="noopener" onClick={openApp}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3.5c5 0 9 3.4 9 7.7s-4 7.7-9 7.7c-1 0-2-.1-2.9-.4L4.6 20.5l1-3.4C4 15.7 3 13.6 3 11.2c0-4.3 4-7.7 9-7.7Z" />
          <path d="M8.5 9h6l-6 5h6" strokeLinecap="round" />
        </svg>
        {children}
      </a>
      <iframe ref={frame} hidden />
    </>
  );
}
