import { Fragment } from "react";

import { tokenizeAnswer } from "@/lib/answer-tokens";

/**
 * Renders an answer with **bold** and citation markers, WITHOUT dangerouslySetInnerHTML.
 * LLM output is untrusted (a crawled page can inject text into it), so it only ever becomes
 * React text nodes and elements, which React escapes. A "<script>" in an answer is shown as text.
 * Parsing (including the citation formats models actually produce) is in lib/answer-tokens.ts.
 */
export function RichText({ text }: { text: string }) {
  return (
    <div className="flex flex-col gap-2">
      {text.split(/\n{2,}/).map((paragraph, p) => (
        <p key={p} className="whitespace-pre-wrap">
          {tokenizeAnswer(paragraph).map((token, i) => {
            if (token.kind === "bold") return <strong key={i} className="font-medium">{token.text}</strong>;
            if (token.kind === "cite") {
              return (
                <sup key={i} className="mx-0.5 rounded bg-md-secondary-container px-1 text-[11px] font-medium text-md-on-secondary-container">
                  {token.n}
                </sup>
              );
            }
            return <Fragment key={i}>{token.text}</Fragment>;
          })}
        </p>
      ))}
    </div>
  );
}
