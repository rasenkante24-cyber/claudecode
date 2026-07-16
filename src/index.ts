#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { closePool } from "./db.js";
import { registerIntrospectionTools } from "./tools/introspection.js";
import { registerQueryTool } from "./tools/query.js";
import { registerDomainTools } from "./tools/domain.js";

async function main() {
  const config = loadConfig();

  const server = new McpServer({
    name: "jtl-wawi-mcp-server",
    version: "0.1.0",
  });

  registerIntrospectionTools(server, config);
  registerQueryTool(server, config);
  registerDomainTools(server, config);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      void closePool().finally(() => process.exit(0));
    });
  }
}

main().catch((err) => {
  console.error("Fataler Fehler beim Start des JTL-Wawi MCP-Servers:", err);
  process.exit(1);
});
