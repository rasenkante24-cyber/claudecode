import { describe, expect, it } from "vitest";
import { assertReadOnlySelect, UnsafeQueryError } from "./sqlGuard.js";

describe("assertReadOnlySelect", () => {
  it("accepts a plain SELECT", () => {
    expect(assertReadOnlySelect("SELECT * FROM tArtikel")).toBe(
      "SELECT * FROM tArtikel"
    );
  });

  it("accepts SELECT with a trailing semicolon", () => {
    expect(assertReadOnlySelect("SELECT 1;")).toBe("SELECT 1");
  });

  it("accepts a WITH ... SELECT CTE", () => {
    const sql = "WITH x AS (SELECT 1 AS a) SELECT * FROM x";
    expect(assertReadOnlySelect(sql)).toBe(sql);
  });

  it("accepts semicolons that live inside string literals", () => {
    const sql = "SELECT * FROM tKunde WHERE cName = 'Muster; Mann'";
    expect(assertReadOnlySelect(sql)).toBe(sql);
  });

  it("rejects empty input", () => {
    expect(() => assertReadOnlySelect("")).toThrow(UnsafeQueryError);
    expect(() => assertReadOnlySelect("   ")).toThrow(UnsafeQueryError);
  });

  it("rejects statements that don't start with SELECT/WITH", () => {
    expect(() => assertReadOnlySelect("UPDATE tArtikel SET x = 1")).toThrow(
      UnsafeQueryError
    );
    expect(() => assertReadOnlySelect("DELETE FROM tKunde")).toThrow(
      UnsafeQueryError
    );
  });

  it("rejects multiple statements separated by semicolons", () => {
    expect(() =>
      assertReadOnlySelect("SELECT 1; DROP TABLE tKunde;")
    ).toThrow(UnsafeQueryError);
  });

  it("rejects SELECT ... INTO (creates a table)", () => {
    expect(() =>
      assertReadOnlySelect("SELECT * INTO NewTable FROM tArtikel")
    ).toThrow(UnsafeQueryError);
  });

  it("rejects EXEC / EXECUTE of stored procedures", () => {
    expect(() => assertReadOnlySelect("EXEC sp_who")).toThrow(
      UnsafeQueryError
    );
    expect(() =>
      assertReadOnlySelect("SELECT 1; EXECUTE xp_cmdshell 'dir'")
    ).toThrow(UnsafeQueryError);
  });

  it("rejects sp_ and xp_ system procedure calls even as first token", () => {
    expect(() => assertReadOnlySelect("sp_executesql N'SELECT 1'")).toThrow(
      UnsafeQueryError
    );
  });

  it("rejects DDL/DCL/backup keywords appearing anywhere", () => {
    for (const stmt of [
      "SELECT * FROM tArtikel; ALTER TABLE tArtikel ADD x INT",
      "SELECT * FROM tArtikel WHERE 1=1 GRANT SELECT ON tKunde TO public",
      "BACKUP DATABASE eazybusiness TO DISK = 'x'",
      "SELECT * FROM OPENROWSET('SQLNCLI', 'x', 'y')",
      "WAITFOR DELAY '00:00:05'",
    ]) {
      expect(() => assertReadOnlySelect(stmt)).toThrow(UnsafeQueryError);
    }
  });

  it("rejects comments, which could otherwise hide a bypass", () => {
    expect(() =>
      assertReadOnlySelect("SELECT * FROM tArtikel -- ; DROP TABLE x")
    ).toThrow(UnsafeQueryError);
    expect(() =>
      assertReadOnlySelect("SELECT * FROM tArtikel /* comment */")
    ).toThrow(UnsafeQueryError);
  });

  it("does not false-positive on column/table names containing forbidden substrings", () => {
    // "kExecutorId"-like column names should not trigger EXEC false positive
    // because word-boundary matching requires non-alnum/underscore around it.
    expect(() =>
      assertReadOnlySelect("SELECT deleteFlag FROM tArtikel")
    ).not.toThrow();
  });
});
