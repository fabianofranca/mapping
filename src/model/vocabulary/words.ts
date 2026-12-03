import { fold } from '../fold';

/** Drops one trailing `s` of a word of more than three letters that does not end in `ss`. */
export function singular(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
    ? word.slice(0, -1)
    : word;
}

/**
 * The folded, singular words of a name (stage #3585, decision 18). Splits at every character that
 * is not a letter or a digit, at a camelCase boundary (before an uppercase letter after a
 * lowercase letter or a digit, and before the last uppercase letter of a run that a lowercase
 * letter follows) and between a letter and a digit. `PrimaryAction` is `primary`, `action`.
 */
export function nameWords(text: string): string[] {
  const spaced = text
    .replaceAll(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replaceAll(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .replaceAll(/(\p{L})(\p{N})/gu, '$1 $2')
    .replaceAll(/(\p{N})(\p{L})/gu, '$1 $2');
  return fold(spaced)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== '')
    .map(singular);
}
