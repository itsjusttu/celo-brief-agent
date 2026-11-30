// Text helpers shared by the server-rendered pages and the browser code.
//
// The site is written in English only; visitors who read another language use their browser's
// translator. So all text is real DOM text, and names and on-chain data carry translate="no":
// left alone, Google Translate even rewrites amounts ("0.25" becomes "0,25").
//
// Google Translate cuts a sentence at every protected term, translates the pieces on their own and
// drops the spaces between them (checked in Chrome). Hence two rules:
//   - a protected term carries the spaces and punctuation around it: keep("0.25 USDT / ") + "week"
//   - sentences put their terms at the end, or use a label and a value, so each piece makes sense

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** Escaped text that translators leave alone, e.g. a plan name, an amount or an address. */
export const keep = (s: unknown) => `<span translate="no">${esc(s)}</span>`;

// Runs on escaped text, hence the lookbehind: "&#39;" is an apostrophe, not subscription #39.
const TERM = [
  String.raw`0x[0-9a-fA-F]{4,}(?:…[0-9a-fA-F]+)?`, // addresses, hashes (also shortened)
  String.raw`(?:[~≥+−]\s?)?\d[\d.,]*\s(?:USDT|CELO)\b`, // amounts
  String.raw`\$\d+(?:\.\d+)?`,
  String.raw`(?<!&)#\d+`, // agent and subscription ids
  String.raw`\b(?:USDT|Recurra) on Celo\b`,
  String.raw`\bRecurraBilling(?:\.\w+)?`,
  String.raw`\b(?:Recurra|USDT|CELO|Celo|Altana|KeyStore|Telegram|Sourcify)\b`,
  String.raw`\bERC-\d+`,
  String.raw`\b[Pp]asskey\b`, // otherwise becomes "password"
  String.raw`\bagent\b`, // otherwise "broker", "representative"...; best at the end of a sentence
].join("|");
const TERMS = new RegExp(String.raw`\s?\(?(?:(?:${TERM})[).,:;…]*\s?)+`, "g");

/** Escaped prose in which those terms, with the spaces and punctuation around them, are protected. */
export const prose = (s: unknown) => esc(s).replace(TERMS, (m) => `<span translate="no">${m}</span>`);
