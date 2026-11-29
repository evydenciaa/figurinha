# MCP local (stdio)

Configure no Antigravity, nas configurações de MCP, substituindo o caminho pelo absoluto:
```json
{"mcpServers":{"figurinha":{"command":"node","args":["C:/Projetos/figurinha/src/mcp.mjs"]}}}
```
Ferramentas: health, list_projects, create_project. A conversão aceita arquivos existentes apenas sob data/inbox (crie a pasta e copie os arquivos autorizados). Não inclui envio. Reinicie o cliente MCP após alterar a configuração. O servidor usa JSON-RPC por linhas, sem logs em stdout.
