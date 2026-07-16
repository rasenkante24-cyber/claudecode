import "dotenv/config";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Fehlende Umgebungsvariable: ${name}`);
  }
  return value;
}

function optionalEnvInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (Number.isNaN(parsed)) {
    throw new Error(`Umgebungsvariable ${name} muss eine Zahl sein, war: ${raw}`);
  }
  return parsed;
}

function optionalEnvBool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  return raw.toLowerCase() === "true" || raw === "1";
}

export interface AppConfig {
  db: {
    server: string;
    port: number;
    database: string;
    user: string;
    password: string;
    encrypt: boolean;
    trustServerCertificate: boolean;
    connectTimeoutMs: number;
    requestTimeoutMs: number;
  };
  maxRows: number;
  queryTimeoutMs: number;
}

export function loadConfig(): AppConfig {
  return {
    db: {
      server: requireEnv("JTL_DB_HOST"),
      port: optionalEnvInt("JTL_DB_PORT", 1433),
      database: requireEnv("JTL_DB_NAME"),
      user: requireEnv("JTL_DB_USER"),
      password: requireEnv("JTL_DB_PASSWORD"),
      encrypt: optionalEnvBool("JTL_DB_ENCRYPT", true),
      trustServerCertificate: optionalEnvBool("JTL_DB_TRUST_SERVER_CERTIFICATE", false),
      connectTimeoutMs: optionalEnvInt("JTL_DB_CONNECT_TIMEOUT_MS", 15_000),
      requestTimeoutMs: optionalEnvInt("JTL_DB_REQUEST_TIMEOUT_MS", 30_000),
    },
    maxRows: optionalEnvInt("JTL_MCP_MAX_ROWS", 500),
    queryTimeoutMs: optionalEnvInt("JTL_MCP_QUERY_TIMEOUT_MS", 20_000),
  };
}
