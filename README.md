# JTL-Wawi MCP-Server

Ein eigener [MCP](https://modelcontextprotocol.io/)-Server, der Claude read-only
Zugriff auf die JTL-Wawi-Datenbank (MS SQL Server) gibt — für regelmäßige,
automatisierte Abfragen (Artikel, Lagerbestände, Kunden, Aufträge, Rechnungen)
direkt aus einem Chat mit Claude heraus.

## Architektur & Sicherheitsmodell

Der Server verbindet sich direkt mit der zugrundeliegenden JTL-Wawi-MSSQL-DB
(dem "sauberen Weg" für regelmäßige Abfragen, ohne Umweg über JTL-Connector/
Shop-Schnittstellen). Damit das nicht zum Risiko für den Live-Betrieb wird,
gibt es mehrere Sicherheitsebenen:

1. **Dedizierter read-only DB-User** (`sql/create-readonly-user.sql`): Der
   MCP-Server verbindet sich **nie** mit einem User, der Schreibrechte auf
   die Mandanten-DB hat. Das ist die wichtigste Grenze — selbst wenn im
   Server-Code ein Fehler wäre, kann die DB nicht verändert werden.
2. **SQL-Guard** (`src/sqlGuard.ts`): Jede über `run_readonly_query`
   eingereichte Query wird serverseitig geprüft — nur eine einzelne
   `SELECT`/`WITH ... SELECT`-Anweisung ist erlaubt, Kommentare, mehrere
   Statements (`;`) und schreibende/administrative Schlüsselwörter
   (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `EXEC`, `sp_`/`xp_`-Prozeduren,
   `OPENROWSET`, `BACKUP`, …) werden abgelehnt.
3. **Row-Limit & Timeout**: Ergebnisse werden serverseitig auf
   `JTL_MCP_MAX_ROWS` Zeilen begrenzt (Standard 500) und Queries nach
   `JTL_MCP_QUERY_TIMEOUT_MS` abgebrochen, um die produktive JTL-Wawi-DB
   nicht durch große/lange Reporting-Queries zu belasten.
4. **`WITH (NOLOCK)`** in den kuratierten Tools, damit Lesezugriffe die
   JTL-Wawi-Anwendung selbst (die parallel schreibt) nicht blockieren.

**Wichtig:** Dieser Server läuft bei euch — auf einem Rechner/Server mit
Netzwerkzugriff auf den SQL-Server der JTL-Wawi. Er wird von Claude Desktop
oder Claude Code lokal als MCP-Server gestartet (stdio) und braucht daher die
DB-Zugangsdaten lokal in einer `.env`-Datei. Zugangsdaten verlassen euer Netz
nicht (außer über die Query-Ergebnisse selbst, die an Claude gehen).

## Verfügbare Tools

| Tool | Zweck |
|---|---|
| `list_tables` | Tabellen der DB auflisten (optional gefiltert), zum Erkunden des Schemas |
| `describe_table` | Spalten + Primärschlüssel einer Tabelle anzeigen |
| `run_readonly_query` | Beliebige read-only `SELECT`-Query ausführen (abgesichert durch SQL-Guard) |
| `list_artikel` | Artikel suchen, inkl. summiertem Lagerbestand |
| `get_artikel_bestand` | Lagerbestand eines Artikels je Warenlager |
| `list_kunden` | Kunden suchen (Kundennr., Firma, Name, E-Mail) |
| `list_auftraege` | Aufträge auflisten (Filter: Kunde, Zeitraum) |
| `get_auftrag_positionen` | Positionszeilen eines Auftrags |
| `list_rechnungen` | Rechnungen auflisten (Filter: Kunde, Zeitraum) |

### Zu den kuratierten Tools (Artikel/Kunden/Aufträge/Rechnungen)

JTL veröffentlicht kein festes, versionsübergreifendes Schema-Contract für
die Wawi-Datenbank — Tabellen-/Spaltennamen können sich je nach Version
unterscheiden. Die kuratierten Tools basieren auf den historisch stabilen
Kern-Tabellen (`tArtikel`, `tLagerbestand`, `tKunde`, `tAuftrag`,
`tAuftragPosition`, `tRechnung`, …). Falls ein Tool mit einem
"Invalid column/object name"-Fehler fehlschlägt:

1. Mit `list_tables` / `describe_table` die tatsächliche Struktur eurer
   JTL-Wawi-Version prüfen.
2. Die betroffene Query in `src/tools/domain.ts` anpassen, oder
3. `run_readonly_query` direkt mit der korrekten Query nutzen.

## Setup

### 1. Read-only DB-User anlegen

`sql/create-readonly-user.sql` auf dem SQL-Server der JTL-Wawi ausführen
(Datenbanknamen und Passwort im Skript zuvor anpassen). Der User bekommt
ausschließlich `db_datareader`-Rechte.

### 2. Installation

```bash
npm install
cp .env.example .env
# .env mit den DB-Zugangsdaten des read-only Users befüllen
npm run build
```

### 3. Verbindung testen

```bash
npm start
```

Der Server spricht MCP über stdio; ein manueller Start zeigt daher keine
Ausgabe, sondern wartet auf JSON-RPC-Requests. Fehler bei der DB-Verbindung
(z.B. falsches Passwort, kein Netzwerkzugriff) erscheinen erst beim ersten
Tool-Aufruf, da die Verbindung lazy aufgebaut wird.

### 4. In Claude Desktop / Claude Code einbinden

In der MCP-Server-Konfiguration (Claude Desktop: `claude_desktop_config.json`,
Claude Code: `claude mcp add` bzw. `.mcp.json`) folgenden Eintrag ergänzen:

```json
{
  "mcpServers": {
    "jtl-wawi": {
      "command": "node",
      "args": ["/absoluter/pfad/zu/diesem/repo/dist/index.js"],
      "env": {
        "JTL_DB_HOST": "...",
        "JTL_DB_PORT": "1433",
        "JTL_DB_NAME": "eazybusiness",
        "JTL_DB_USER": "jtl_mcp_readonly",
        "JTL_DB_PASSWORD": "...",
        "JTL_DB_ENCRYPT": "true",
        "JTL_DB_TRUST_SERVER_CERTIFICATE": "false"
      }
    }
  }
}
```

Danach Claude Desktop/Code neu starten — die Tools stehen dann in jedem
Chat zur Verfügung.

## Entwicklung

```bash
npm run dev        # Server direkt aus src/ starten (tsx, ohne vorherigen Build)
npm run typecheck  # nur TypeScript-Typprüfung
npm test           # Unit-Tests (v.a. SQL-Guard)
```

## Umgebungsvariablen

Siehe `.env.example` für alle verfügbaren Variablen (DB-Verbindung,
Timeouts, `JTL_MCP_MAX_ROWS`, `JTL_MCP_QUERY_TIMEOUT_MS`).
