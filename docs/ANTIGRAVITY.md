# Antigravity atual (App 2.36.0 — 27/11/2026)

Abra o projeto local Windows, confirme a branch e o git status. Skills estão em .agents/skills, cada uma com SKILL.md e frontmatter. A App atual relê rules/skills por turno e atualiza a lista ao abrir Customizations; no CLI use /skills reload. Não migre para workflows antigos. Referências: https://antigravity.google/docs/changelog ; https://antigravity.google/docs/customization-discovery/ ; https://antigravity.google/docs/migration/workflows-to-skills .

Ordem: /figurinha-bootstrap, /figurinha-auditoria, /figurinha-homologacao (última somente sob autorização). Execute npm run doctor e npm test. Use MCP local conforme docs/MCP.md. Não expor servidor, não desabilitar permissões globais, não enviar mídia de cliente para agente remoto. Se disponível, use subagentes apenas para análises independentes de protocolo, UI e testes, sem escritores concorrentes nos mesmos arquivos. Validação final por um agente integrador.
