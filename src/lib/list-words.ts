/** "a", "a and b", "a, b and c". */
export const listWords = (words: readonly string[], last = 'and'): string =>
  words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words[words.length - 1]}`;
