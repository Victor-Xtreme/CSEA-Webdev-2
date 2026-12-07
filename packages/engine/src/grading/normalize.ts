export type MatchOptions = {
  ignoreCase?: boolean;
  ignoreWhitespace?: boolean;
  ignorePunctuation?: boolean;
  ignoreArticles?: boolean;
};

/**
 * Normalises free text for comparison. All options default to true.
 * - ignoreCase: lower-cases.
 * - ignorePunctuation: removes Unicode punctuation (so "U.S.A." becomes "usa"). Symbols such as + are kept.
 * - ignoreWhitespace: collapses runs of whitespace to one space and trims.
 * - ignoreArticles: strips a leading English "the", "a" or "an" when more words follow.
 * Apply the same function to the submission and to every accepted answer.
 */
export function normalizeText(input: string, match: MatchOptions = {}): string {
  const {
    ignoreCase = true,
    ignoreWhitespace = true,
    ignorePunctuation = true,
    ignoreArticles = true,
  } = match;
  let s = input.normalize("NFC");
  if (ignoreCase) s = s.toLowerCase();
  if (ignorePunctuation) s = s.replace(/\p{P}/gu, "");
  if (ignoreWhitespace) s = s.replace(/\s+/g, " ").trim();
  if (ignoreArticles) s = s.replace(/^(?:the|an|a)\s+(?=\S)/iu, "");
  return s;
}
