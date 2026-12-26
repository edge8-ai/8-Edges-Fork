"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PreviewRow } from "@/kernel/ui/PreviewRow";

// One review cycle in the Reviews table. A click opens it in a drawer, and so
// does the URL: a link here, and every action on this page, names the cycle in
// ?open=. Closing a drawer the URL opened clears the URL, so a refresh does not
// bring it back and the next action on the same cycle can open it again.
export function ReviewCycleRow({
  children,
  title,
  eyebrow,
  detail,
  urlNames,
  notice,
}: {
  children: ReactNode;
  title: string;
  eyebrow: string;
  detail: ReactNode;
  urlNames: "this" | "other" | null;
  /** What the action that led here said, shown in the drawer it opened. */
  notice: string | null;
}) {
  const router = useRouter();
  return (
    <PreviewRow
      title={title}
      eyebrow={eyebrow}
      preview={detail}
      drawerClassName="ats-review-drawer"
      subhead={
        notice ? (
          <div className="ats-review-notice" role="status">
            {notice}
          </div>
        ) : undefined
      }
      urlNames={urlNames}
      onClosed={() => {
        if (urlNames === "this") router.replace("/admin/talent/reviews", { scroll: false });
      }}
    >
      {children}
    </PreviewRow>
  );
}
