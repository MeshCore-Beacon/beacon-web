import type { MouseEvent, ReactNode } from "react";
import { Tooltip } from "./Tooltip";

// An icon button whose explanation opens on hover, focus or tap. The lines are also its accessible name.
export function IconTip({ text, children, className = "" }: { text: string | (string | false | null | undefined)[]; children: ReactNode; className?: string }) {
  const lines = (Array.isArray(text) ? text : [text]).filter((line): line is string => !!line);
  // preventDefault stops a tip inside <summary> from toggling its <details>
  const stop = (e: MouseEvent) => e.preventDefault();
  return (
    <Tooltip wrap clickOpens className="align-middle" label={lines.map((line) => <span key={line} className="mt-1.5 block first:mt-0">{line}</span>)}>
      <button type="button" onClick={stop} className={`inline-flex shrink-0 cursor-help items-center ${className}`}>
        <span aria-hidden className="inline-flex">{children}</span>
        <span className="sr-only">{lines.join(" ")}</span>
      </button>
    </Tooltip>
  );
}
