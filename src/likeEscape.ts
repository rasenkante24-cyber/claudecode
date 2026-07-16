/** Escapes T-SQL LIKE wildcard characters in user-supplied search terms. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_[\]]/g, (ch) => `\\${ch}`);
}

/** Wraps an escaped term in %...% for a "contains" LIKE match. */
export function containsPattern(term: string): string {
  return `%${escapeLike(term)}%`;
}
