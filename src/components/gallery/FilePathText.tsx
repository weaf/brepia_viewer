import { Fragment } from "react";
import { cn } from "@/lib/utils";

/**
 * A file path that wraps at path separators and before file extensions
 * instead of mid-word ("Baloon/baloon.s cad"). <wbr> marks the preferred
 * break points; overflow-wrap: break-word (Tailwind break-words) only
 * breaks inside a segment when that segment alone cannot fit the line.
 */
export function FilePathText({
  path,
  className,
}: {
  path: string;
  className?: string;
}) {
  const tokens = path.match(/[^/.]+|\/|\.[^/.]*/g) ?? [path];
  return (
    <span
      className={cn("min-w-0 break-words [word-break:normal]", className)}
      title={path}
    >
      {tokens.map((token, index) => (
        <Fragment key={index}>
          {index > 0 && (tokens[index - 1] === "/" || token.startsWith(".")) && (
            <wbr />
          )}
          {token}
        </Fragment>
      ))}
    </span>
  );
}
