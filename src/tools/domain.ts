import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ConnectionPool } from "mssql";
import type { AppConfig } from "../config.js";
import { getPool } from "../db.js";
import { containsPattern } from "../likeEscape.js";

/**
 * Column/table names below reflect the well-known, historically stable core
 * of the JTL-Wawi ("eazybusiness") schema. JTL does not publish a fixed
 * schema contract, and field names can differ between installations/
 * versions. If a tool below errors with an invalid column/object name, use
 * 'describe_table' to check your actual schema and adjust these queries.
 *
 * All queries use WITH (NOLOCK) since JTL-Wawi is a live transactional ERP
 * system — these read-only reporting queries should not block real writes
 * from the Wawi client itself.
 */

function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text:
          `Fehler bei der Ausführung: ${message}\n` +
          `Hinweis: Tabellen-/Spaltennamen können je nach JTL-Wawi-Version abweichen. ` +
          `Mit 'describe_table' die tatsächliche Struktur prüfen.`,
      },
    ],
  };
}

async function run(pool: ConnectionPool, sql: string, inputs: Record<string, unknown>) {
  const request = pool.request();
  for (const [key, value] of Object.entries(inputs)) {
    request.input(key, value);
  }
  return request.query(sql);
}

export function registerDomainTools(server: McpServer, config: AppConfig): void {
  server.registerTool(
    "list_artikel",
    {
      title: "Artikel suchen",
      description:
        "Sucht Artikel (tArtikel) nach Artikelnummer oder Name und liefert Basisdaten inkl. summiertem Lagerbestand über alle Warenlager (tLagerbestand). Ohne 'search' werden die zuletzt angelegten Artikel geliefert.",
      inputSchema: {
        search: z.string().optional().describe("Suchbegriff für Artikelnummer oder Name (Teilstring)."),
        limit: z.number().int().min(1).max(500).default(50),
      },
    },
    async ({ search, limit }) => {
      try {
        const pool = await getPool(config);
        const where = search ? "WHERE a.cArtNr LIKE @search ESCAPE '\\' OR a.cName LIKE @search ESCAPE '\\'" : "";
        const result = await run(
          pool,
          `SELECT TOP (@limit) a.kArtikel, a.cArtNr, a.cName, a.fVKNetto, a.cAktiv,
                  lb.fLagerbestandSumme
           FROM tArtikel a WITH (NOLOCK)
           LEFT JOIN (
             SELECT kArtikel, SUM(fLagerbestand) AS fLagerbestandSumme
             FROM tLagerbestand WITH (NOLOCK)
             GROUP BY kArtikel
           ) lb ON lb.kArtikel = a.kArtikel
           ${where}
           ORDER BY a.kArtikel DESC`,
          { limit, ...(search ? { search: containsPattern(search) } : {}) }
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "get_artikel_bestand",
    {
      title: "Lagerbestand eines Artikels",
      description:
        "Liefert den Lagerbestand eines einzelnen Artikels (tLagerbestand) je Warenlager (tWarenLager), per Artikelnummer oder interner kArtikel-ID.",
      inputSchema: {
        artikelNr: z.string().optional().describe("Artikelnummer (cArtNr)."),
        kArtikel: z.number().int().optional().describe("Interne Artikel-ID."),
      },
    },
    async ({ artikelNr, kArtikel }) => {
      if (!artikelNr && !kArtikel) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: "Bitte artikelNr oder kArtikel angeben." }],
        };
      }
      try {
        const pool = await getPool(config);
        const where = kArtikel ? "a.kArtikel = @kArtikel" : "a.cArtNr = @artikelNr";
        const result = await run(
          pool,
          `SELECT a.kArtikel, a.cArtNr, a.cName, wl.cName AS Warenlager,
                  lb.fLagerbestand, lb.fVerfuegbar, lb.fReserviert
           FROM tArtikel a WITH (NOLOCK)
           JOIN tLagerbestand lb WITH (NOLOCK) ON lb.kArtikel = a.kArtikel
           JOIN tWarenLager wl WITH (NOLOCK) ON wl.kWarenLager = lb.kWarenLager
           WHERE ${where}`,
          kArtikel ? { kArtikel } : { artikelNr }
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "list_kunden",
    {
      title: "Kunden suchen",
      description:
        "Sucht Kunden (tKunde) nach Kundennummer, Firma, Name oder E-Mail.",
      inputSchema: {
        search: z.string().optional().describe("Suchbegriff für Kundennummer, Firma, Name oder E-Mail."),
        limit: z.number().int().min(1).max(500).default(50),
      },
    },
    async ({ search, limit }) => {
      try {
        const pool = await getPool(config);
        const where = search
          ? `WHERE k.cKundenNr LIKE @search ESCAPE '\\' OR k.cFirma LIKE @search ESCAPE '\\'
             OR k.cNachname LIKE @search ESCAPE '\\' OR k.cMail LIKE @search ESCAPE '\\'`
          : "";
        const result = await run(
          pool,
          `SELECT TOP (@limit) k.kKunde, k.cKundenNr, k.cFirma, k.cVorname, k.cNachname, k.cMail
           FROM tKunde k WITH (NOLOCK)
           ${where}
           ORDER BY k.kKunde DESC`,
          { limit, ...(search ? { search: containsPattern(search) } : {}) }
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "list_auftraege",
    {
      title: "Aufträge auflisten",
      description:
        "Listet Aufträge (tAuftrag), optional gefiltert nach Kunde (kKunde) und Erstelldatum (von/bis, Format YYYY-MM-DD). Die Auftragssumme wird aus tAuftragPosition berechnet (verlässlicher als ggf. abweichend benannte Summenspalten).",
      inputSchema: {
        kKunde: z.number().int().optional().describe("Interne Kunden-ID zum Filtern."),
        von: z.string().optional().describe("Startdatum YYYY-MM-DD (inklusive), Filter auf dErstellt."),
        bis: z.string().optional().describe("Enddatum YYYY-MM-DD (inklusive), Filter auf dErstellt."),
        limit: z.number().int().min(1).max(500).default(50),
      },
    },
    async ({ kKunde, von, bis, limit }) => {
      try {
        const pool = await getPool(config);
        const conditions: string[] = [];
        const inputs: Record<string, unknown> = { limit };
        if (kKunde !== undefined) {
          conditions.push("au.kKunde = @kKunde");
          inputs.kKunde = kKunde;
        }
        if (von) {
          conditions.push("au.dErstellt >= @von");
          inputs.von = von;
        }
        if (bis) {
          conditions.push("au.dErstellt < DATEADD(DAY, 1, @bis)");
          inputs.bis = bis;
        }
        const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

        const result = await run(
          pool,
          `SELECT TOP (@limit) au.kAuftrag, au.cAuftragsNr, au.kKunde, au.dErstellt,
                  pos.summe AS fGesamtsummeBruttoBerechnet
           FROM tAuftrag au WITH (NOLOCK)
           OUTER APPLY (
             SELECT SUM(p.fAnzahl * p.fVKBrutto) AS summe
             FROM tAuftragPosition p WITH (NOLOCK)
             WHERE p.kAuftrag = au.kAuftrag
           ) pos
           ${where}
           ORDER BY au.dErstellt DESC`,
          inputs
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "get_auftrag_positionen",
    {
      title: "Auftragspositionen abrufen",
      description: "Liefert die Positionszeilen (tAuftragPosition) eines Auftrags per kAuftrag.",
      inputSchema: {
        kAuftrag: z.number().int().describe("Interne Auftrags-ID."),
      },
    },
    async ({ kAuftrag }) => {
      try {
        const pool = await getPool(config);
        const result = await run(
          pool,
          `SELECT kAuftragPosition, kArtikel, cArtNr, cName, fAnzahl, fVKNetto, fVKBrutto
           FROM tAuftragPosition WITH (NOLOCK)
           WHERE kAuftrag = @kAuftrag
           ORDER BY kAuftragPosition`,
          { kAuftrag }
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    "list_rechnungen",
    {
      title: "Rechnungen auflisten",
      description:
        "Listet Rechnungen (tRechnung), optional gefiltert nach Kunde (kKunde) und Erstelldatum (von/bis, Format YYYY-MM-DD).",
      inputSchema: {
        kKunde: z.number().int().optional().describe("Interne Kunden-ID zum Filtern."),
        von: z.string().optional().describe("Startdatum YYYY-MM-DD (inklusive), Filter auf dErstellt."),
        bis: z.string().optional().describe("Enddatum YYYY-MM-DD (inklusive), Filter auf dErstellt."),
        limit: z.number().int().min(1).max(500).default(50),
      },
    },
    async ({ kKunde, von, bis, limit }) => {
      try {
        const pool = await getPool(config);
        const conditions: string[] = [];
        const inputs: Record<string, unknown> = { limit };
        if (kKunde !== undefined) {
          conditions.push("r.kKunde = @kKunde");
          inputs.kKunde = kKunde;
        }
        if (von) {
          conditions.push("r.dErstellt >= @von");
          inputs.von = von;
        }
        if (bis) {
          conditions.push("r.dErstellt < DATEADD(DAY, 1, @bis)");
          inputs.bis = bis;
        }
        const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

        const result = await run(
          pool,
          `SELECT TOP (@limit) r.kRechnung, r.cRechnungsNr, r.kAuftrag, r.kKunde, r.dErstellt
           FROM tRechnung r WITH (NOLOCK)
           ${where}
           ORDER BY r.dErstellt DESC`,
          inputs
        );
        return textResult(JSON.stringify(result.recordset, null, 2));
      } catch (err) {
        return errorResult(err);
      }
    }
  );
}
