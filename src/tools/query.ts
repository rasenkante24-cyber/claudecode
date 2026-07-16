import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AppConfig } from "../config.js";
import { getPool, runQuery } from "../db.js";
import { assertReadOnlySelect, UnsafeQueryError } from "../sqlGuard.js";

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

export function registerQueryTool(server: McpServer, config: AppConfig): void {
  server.registerTool(
    "run_readonly_query",
    {
      title: "Read-only SQL-Query gegen JTL-Wawi",
      description:
        `Führt eine einzelne, read-only SELECT-Anweisung gegen die JTL-Wawi-Datenbank aus. ` +
        `Nur SELECT (bzw. WITH ... SELECT) ist erlaubt; INSERT/UPDATE/DELETE/DROP/ALTER/EXEC und ähnliche ` +
        `schreibende oder administrative Statements werden abgelehnt. Ergebnisse werden auf maximal ${config.maxRows} ` +
        `Zeilen begrenzt (truncated=true zeigt an, dass mehr Zeilen vorhanden wären). ` +
        `Verwende zuvor 'list_tables'/'describe_table', um Tabellen- und Spaltennamen der eigenen JTL-Wawi-Version zu ermitteln.`,
      inputSchema: {
        sql: z.string().min(1).describe("Eine einzelne SELECT- oder WITH-...-SELECT-Anweisung."),
      },
    },
    async ({ sql }) => {
      let safeSql: string;
      try {
        safeSql = assertReadOnlySelect(sql);
      } catch (err) {
        if (err instanceof UnsafeQueryError) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: `Query abgelehnt: ${err.message}` }],
          };
        }
        throw err;
      }

      const pool = await getPool(config);
      try {
        const result = await runQuery(pool, safeSql, {
          maxRows: config.maxRows,
          timeoutMs: config.queryTimeoutMs,
        });
        return textResult(
          JSON.stringify(
            {
              rowCount: result.rowCount,
              truncated: result.truncated,
              columns: result.columns,
              rows: result.rows,
            },
            null,
            2
          )
        );
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Fehler bei der Ausführung: ${err instanceof Error ? err.message : String(err)}`,
            },
          ],
        };
      }
    }
  );
}
