import { useEffect, useRef, type ReactNode } from "react";

/** A button with a small list under it. Closes when you pick something, click elsewhere or press Escape. */
export function MoreMenu({ label = "More", current, children }: { label?: string; current?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false; };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && ref.current?.open) { ref.current.open = false; ref.current.querySelector("summary")?.focus(); } };
    document.addEventListener("click", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", escape); };
  }, []);
  return (
    <details ref={ref} className="moreMenu">
      <summary aria-current={current ? "page" : undefined}>{label} <span aria-hidden="true">▾</span></summary>
      <div className="moreMenuPanel" onClick={() => { if (ref.current) ref.current.open = false; }}>{children}</div>
    </details>
  );
}
