/**
 * Validates that a user-supplied SQL string is a single, read-only
 * SELECT/WITH statement, safe to run against the JTL-Wawi database with a
 * read-only DB login as defense in depth.
 */

export class UnsafeQueryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeQueryError";
  }
}

// Keywords that indicate a write, schema change, privilege change, server
// control, or linked-server/external access — never allowed.
const FORBIDDEN_KEYWORDS = [
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
  "DROP",
  "ALTER",
  "CREATE",
  "TRUNCATE",
  "EXEC",
  "EXECUTE",
  "GRANT",
  "REVOKE",
  "DENY",
  "BACKUP",
  "RESTORE",
  "OPENROWSET",
  "OPENQUERY",
  "OPENDATASOURCE",
  "WAITFOR",
  "SHUTDOWN",
  "KILL",
  "DBCC",
  "BULK",
  "RECONFIGURE",
  "INTO", // blocks "SELECT ... INTO NewTable" writes
];

/** Masks string literals ('...', with '' as escaped quote) with spaces so
 * their contents can't trigger keyword/semicolon false positives (or hide
 * a bypass) and so they're excluded from later scans. */
function maskStringLiterals(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") {
      out += " ";
      i++;
      while (i < sql.length) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          out += "  ";
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          out += " ";
          i++;
          break;
        }
        out += " ";
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function containsComment(sql: string): boolean {
  return sql.includes("--") || sql.includes("/*") || sql.includes("*/");
}

function containsForbiddenKeyword(maskedSql: string): string | null {
  const upper = maskedSql.toUpperCase();
  for (const keyword of FORBIDDEN_KEYWORDS) {
    const pattern = new RegExp(`(^|[^A-Z0-9_])${keyword}([^A-Z0-9_]|$)`);
    if (pattern.test(upper)) {
      return keyword;
    }
  }
  // system/extended stored procedure prefixes, e.g. sp_executesql, xp_cmdshell
  if (/(^|[^A-Z0-9_])(SP|XP)_[A-Z0-9_]+/.test(upper)) {
    return "sp_/xp_ Prozeduraufruf";
  }
  return null;
}

/**
 * Throws UnsafeQueryError if the query is not a safe single read-only
 * statement. Returns the trimmed query (without a single trailing
 * semicolon) otherwise.
 */
export function assertReadOnlySelect(rawSql: string): string {
  if (typeof rawSql !== "string" || rawSql.trim().length === 0) {
    throw new UnsafeQueryError("Leere Query.");
  }

  let sql = rawSql.trim();
  // Allow exactly one optional trailing semicolon.
  sql = sql.replace(/;\s*$/, "");

  if (containsComment(sql)) {
    throw new UnsafeQueryError(
      "SQL-Kommentare (--, /* */) sind in Queries nicht erlaubt."
    );
  }

  const masked = maskStringLiterals(sql);

  if (masked.includes(";")) {
    throw new UnsafeQueryError(
      "Es ist nur eine einzelne SELECT-Anweisung erlaubt (kein ';' im Statement)."
    );
  }

  const trimmedMasked = masked.trim();
  const startsReadOnly = /^(SELECT|WITH)\b/i.test(trimmedMasked);
  if (!startsReadOnly) {
    throw new UnsafeQueryError(
      "Nur SELECT- (oder WITH ... SELECT-) Anweisungen sind erlaubt."
    );
  }

  const forbidden = containsForbiddenKeyword(masked);
  if (forbidden) {
    throw new UnsafeQueryError(
      `Query enthält ein nicht erlaubtes Schlüsselwort: ${forbidden}`
    );
  }

  return sql;
}
