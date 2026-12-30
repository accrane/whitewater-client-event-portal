// Search inside a contact's conversation: which messages match, and where the
// words sit in a piece of text so they can be highlighted. Every word typed
// must appear somewhere in the message, in any order, as in the contract
// form's catalog search.
//
// Import-free so the tests can load it directly.

export function searchWords(query: string): string[] {
  return [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
}

export function messageMatches(
  message: { subject: string | null; body: string },
  words: readonly string[],
): boolean {
  const haystack = `${message.subject ?? ""}\n${message.body}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

// [start, end) of every occurrence of every word.
export function findWordRanges(
  text: string,
  words: readonly string[],
): [number, number][] {
  const lower = text.toLowerCase();
  // A few characters change length in lower case, which would shift every
  // position after them; skip the highlight rather than mark the wrong text.
  if (lower.length !== text.length) return [];
  const ranges: [number, number][] = [];
  for (const word of words) {
    if (!word) continue;
    for (
      let at = lower.indexOf(word);
      at !== -1;
      at = lower.indexOf(word, at + word.length)
    ) {
      ranges.push([at, at + word.length]);
    }
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}
