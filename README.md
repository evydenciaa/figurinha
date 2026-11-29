# Evydência Figurinha Studio

Editor local para Windows: converte vídeo/GIF/imagem em WebP 512×512, áudio Ogg/Opus e prévia MP4; guarda projetos em biblioteca local. Não é um aplicativo oficial do WhatsApp.

## Executar

1. Instale Node.js 22+ e FFmpeg completo com libwebp_anim, libopus e libx264. No Windows: `winget install OpenJS.NodeJS.LTS` e `winget install Gyan.FFmpeg`. Reabra o terminal.
2. Clone: `git clone https://github.com/evydenciaa/figurinha.git`.
3. Entre na pasta e execute `npm run doctor`, `npm test`, `npm start` (ou start.cmd).
4. Abra http://127.0.0.1:8787. Selecione a mídia, o som original ou externo e o trecho. Converta, visualize e baixe os arquivos.

Sem npm install para o editor: apenas Node e FFmpeg. Os arquivos ficam em data/library (ignorado pelo Git). O serviço escuta somente loopback; não exponha em rede.

## Envio WhatsApp

O WebP e o áudio são separados; não equivalem a um sticker sonoro entregue. O envio experimental está isolado em integrations/whatsapp; leia docs/HOMOLOGACAO.md. Nunca use o número comercial para a primeira homologação. Não há integração de produção com Z-API.

## Antigravity

Leia AGENTS.md. Use /figurinha-bootstrap e /figurinha-homologacao. O MCP local expõe diagnóstico, lista e conversão; não envia mensagens. Veja docs/MCP.md.

## Estado

MVP com código de conversão real; resultados de CI e testes de aparelho devem ser consultados antes de declarar estabilidade. Nenhum envio real foi homologado neste commit.

## Revisão V2
Veja [auditoria das issues e PRs](docs/AUDITORIA-V2.md) e [Antigravity atual](docs/ANTIGRAVITY.md). O laboratório agora valida a integridade das duas mídias, injeta EXIF em memória e usa buffers diretamente, sem recodificar o MP4. Envio físico continua pendente.

## Revisão V3
Veja [auditoria de performance](docs/AUDITORIA-V3.md). Conversão registra tempos por fase, áudio e vídeo são processados em paralelo, áudio inicia em zero, prévia usa streaming HTTP e a biblioteca tem busca local. O transporte continua experimental.

## Primeira instalação (Antigravity)
Siga [docs/PRIMEIRA-EXECUCAO.md](docs/PRIMEIRA-EXECUCAO.md) e a skill `/figurinha-primeira-execucao`. Execute `npm run verify`, `npm run bench -- 3`, `npm run launch`. O smoke usa uma biblioteca temporária e testa HTTP, conversão e persistência sem conta WhatsApp. No Windows, start.cmd abre o navegador e mantém o servidor nesta janela.

## Google Flow · Fundo transparente
Modo Chroma key disponível no editor. Para noelsticker.mp4, use cor #12c424, tolerância 0.16, suavidade 0.06, Preservar e ajuste integral. Consulte docs/NOEL-CHROMA.md. O WebP final aparece sobre quadriculado; MP4 é apenas conferência audiovisual.
