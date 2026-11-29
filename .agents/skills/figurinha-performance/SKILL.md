---
name: figurinha-performance
description: Medir e otimizar conversão e UX no Windows preservando compatibilidade sonora.
---
Leia AGENTS.md e docs/AUDITORIA-V3.md. Rode npm run doctor e npm test. Faça benchmark com mídias sintéticas ou autorizadas, 3 repetições por perfil e registre CPU, tempo, tamanho, qualidade e tentativas. Compare decodificação única, amostras e cache antes de mudar o código. Teste drag/drop, busca, recorte, Range no Chrome e execução do MCP. Preserve PTS zero, hashes e limite de 2 workers por conversão. Não conectar WhatsApp nem executar disparos. Homologação de protocolo é skill separada.

Execute `npm run bench -- 3` e registre JSON local. Use 10 repetições para p95 mais informativo; não commitar arquivos de clientes. Verifique upload binário e rota JSON legada. Não confundir redução de bytes com aceleração medida.
