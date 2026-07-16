-- Legt einen dedizierten, rein lesenden SQL-Login für den JTL-Wawi MCP-Server an.
-- Auf dem SQL-Server ausführen, auf dem die JTL-Wawi Mandanten-DB liegt.
--
-- WICHTIG:
--   1. Passwort unten ersetzen (starkes, langes Passwort).
--   2. <MANDANT_DB> durch den tatsächlichen Datenbanknamen ersetzen
--      (Standard bei JTL-Wawi häufig 'eazybusiness', kann aber abweichen).
--   3. Dieses Skript vergibt AUSSCHLIESSLICH Lesezugriff (db_datareader).
--      Der MCP-Server soll und muss keine Schreibrechte auf die JTL-Wawi-DB
--      haben — das ist die wichtigste Sicherheitsgrenze dieser Lösung.

USE master;
GO

IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = 'jtl_mcp_readonly')
BEGIN
    CREATE LOGIN jtl_mcp_readonly WITH PASSWORD = 'BITTE-STARKES-PASSWORT-EINTRAGEN!';
END
GO

USE [<MANDANT_DB>];
GO

IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = 'jtl_mcp_readonly')
BEGIN
    CREATE USER jtl_mcp_readonly FOR LOGIN jtl_mcp_readonly;
END
GO

ALTER ROLE db_datareader ADD MEMBER jtl_mcp_readonly;
GO

-- Optional, aber empfohlen: sicherstellen, dass der User in keiner
-- schreibenden Rolle landet (falls das Login zuvor schon existierte).
IF EXISTS (
    SELECT 1 FROM sys.database_role_members drm
    JOIN sys.database_principals r ON r.principal_id = drm.role_principal_id
    JOIN sys.database_principals u ON u.principal_id = drm.member_principal_id
    WHERE r.name = 'db_datawriter' AND u.name = 'jtl_mcp_readonly'
)
BEGIN
    ALTER ROLE db_datawriter DROP MEMBER jtl_mcp_readonly;
END
GO
