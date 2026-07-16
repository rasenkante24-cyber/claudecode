import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AppConfig } from "../config.js";
import { getPool } from "../db.js";
import { containsPattern } from "../likeEscape.js";

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

/**
 * These introspection queries are fixed, parameterized SQL written by us
 * (not user-supplied), so they bypass sqlGuard/runQuery's row-streaming cap
 * and just use plain parameterized requests directly.
 */
export function registerIntrospectionTools(server: McpServer, config: AppConfig): void {
  server.registerTool(
    "list_tables",
    {
      title: "JTL-Wawi Tabellen auflisten",
      description:
        "Listet Tabellen im dbo-Schema der JTL-Wawi-Datenbank auf. Optional gefiltert nach einem Namensmuster (z.B. 'Artikel' findet tArtikel, tArtikelBeschreibung, ...). Nützlich, um die tatsächliche Tabellenstruktur der eigenen JTL-Wawi-Version zu erkunden, bevor eine SELECT-Query geschrieben wird.",
      inputSchema: {
        namePattern: z
          .string()
          .optional()
          .describe("Teilstring des Tabellennamens, z.B. 'Kunde' oder 'Auftrag'."),
      },
    },
    async ({ namePattern }) => {
      const pool = await getPool(config);
      const request = pool.request();
      let sql =
        "SELECT TOP (2000) TABLE_SCHEMA, TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE'";
      if (namePattern) {
        request.input("pattern", containsPattern(namePattern));
        sql += " AND TABLE_NAME LIKE @pattern ESCAPE '\\'";
      }
      sql += " ORDER BY TABLE_SCHEMA, TABLE_NAME";

      const result = await request.query(sql);
      return textResult(JSON.stringify(result.recordset, null, 2));
    }
  );

  server.registerTool(
    "describe_table",
    {
      title: "JTL-Wawi Tabelle beschreiben",
      description:
        "Zeigt Spalten (Name, Datentyp, Nullable) und Primärschlüssel-Spalten einer Tabelle in der JTL-Wawi-Datenbank. Vor dem Schreiben einer SELECT-Query auf eine unbekannte Tabelle verwenden, um die korrekten Spaltennamen für die installierte JTL-Wawi-Version zu bestätigen.",
      inputSchema: {
        tableName: z.string().min(1).describe("Tabellenname, z.B. 'tArtikel'."),
        schemaName: z.string().default("dbo").describe("DB-Schema, Standard 'dbo'."),
      },
    },
    async ({ tableName, schemaName }) => {
      const pool = await getPool(config);

      const columnsRequest = pool.request();
      columnsRequest.input("tableName", tableName);
      columnsRequest.input("schemaName", schemaName);
      const columnsResult = await columnsRequest.query(
        `SELECT COLUMN_NAME, DATA_TYPE, IS_NULLABLE, CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE
         FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_NAME = @tableName AND TABLE_SCHEMA = @schemaName
         ORDER BY ORDINAL_POSITION`
      );

      if (columnsResult.recordset.length === 0) {
        return textResult(
          `Keine Tabelle '${schemaName}.${tableName}' gefunden (oder keine Spalten sichtbar für den DB-User).`
        );
      }

      const pkRequest = pool.request();
      pkRequest.input("tableName", tableName);
      pkRequest.input("schemaName", schemaName);
      const pkResult = await pkRequest.query(
        `SELECT kcu.COLUMN_NAME
         FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
         JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE kcu
           ON tc.CONSTRAINT_NAME = kcu.CONSTRAINT_NAME AND tc.TABLE_SCHEMA = kcu.TABLE_SCHEMA
         WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
           AND tc.TABLE_NAME = @tableName AND tc.TABLE_SCHEMA = @schemaName
         ORDER BY kcu.ORDINAL_POSITION`
      );

      return textResult(
        JSON.stringify(
          {
            table: `${schemaName}.${tableName}`,
            primaryKey: pkResult.recordset.map((r: { COLUMN_NAME: string }) => r.COLUMN_NAME),
            columns: columnsResult.recordset,
          },
          null,
          2
        )
      );
    }
  );
}
