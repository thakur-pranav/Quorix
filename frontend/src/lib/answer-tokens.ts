/**
 * Splits an answer paragraph into plain text, **bold** and citation markers, for RichText.
 * LLM output is untrusted, so this is parsing, never HTML: every token becomes a React text node.
 *
 * Citations: the prompt asks for [1], but models don't always comply. gpt-oss sometimes writes
 * full-width CJK brackets, 【1】, or its browsing-tool style 【1†L3-L8】 (seen in production).
 * All three become the passage number; anything else stays as literal text.
 */
export type AnswerToken = { kind: "text"; text: string } | { kind: "bold"; text: string } | { kind: "cite"; n: number };

const TOKEN = /(\*\*[^*]+\*\*|\[\d{1,3}\]|【\d{1,3}(?:†[^】]{0,40})?】)/g;
const BOLD = /^\*\*([^*]+)\*\*$/;
const CITE = /^(?:\[(\d{1,3})\]|【(\d{1,3})(?:†[^】]{0,40})?】)$/;

export function tokenizeAnswer(paragraph: string): AnswerToken[] {
  const tokens: AnswerToken[] = [];
  for (const part of paragraph.split(TOKEN)) {
    if (!part) continue;
    const bold = BOLD.exec(part);
    const cite = CITE.exec(part);
    if (bold) tokens.push({ kind: "bold", text: bold[1] });
    else if (cite) tokens.push({ kind: "cite", n: Number(cite[1] ?? cite[2]) });
    else tokens.push({ kind: "text", text: part });
  }
  return tokens;
}
