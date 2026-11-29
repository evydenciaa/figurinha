# Auditoria V3 — 29/11/2026

Base 214658cc; três CIs anteriores aprovados. Fontes reabertas:
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/pull/13 : v0.2.2, filtro aresample com first_pts=0; regressão com som atrasado. Possível causa da issue #6, não confirmada.
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/pull/12 : v0.2.1, duração automática de vídeo até 30 s no upstream; nosso limite conservador continua 10.
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/blob/main/src/convert.ts : normaliza vídeo uma vez e estima compressão com amostras. Não portado ainda: medir com benchmark antes de trocar o pipeline.
- https://github.com/haythamasalama/sound-sticker-maker/blob/main/docs/ARCHITECTURE.md : dedup de frames, amostras de compressão, transferência de buffers e processamento no navegador. Extensão usa módulos internos do WhatsApp; não copiar essa dependência para o núcleo.
- https://github.com/WhiskeySockets/Baileys/issues/2932 : workaround permanece experimental; nenhum novo comentário relevante na consulta.
- https://github.com/alkhrzmy/wa-sound-sticker/tree/5ffe38bad5434e94a62b3a5ddc26580c8a8844ff : SHA permanece inalterado; manter adaptador isolado.

## Implementado
Normalização do PTS inicial do áudio, validação do contêiner e início, extração de áudio e codificação visual em paralelo (máximo 2 processos de trabalho), reutilização do probe de origem, métricas reais por fase e número de tentativas, HTTP Range/streaming para preview sem carregar o arquivo inteiro, cache curto do diagnóstico, prévia local imediata e drag/drop, duração sugerida a partir do vídeo, filtro da biblioteca e atualização incremental após conversão. Testes de regressão PTS e Range. Sem mudança do formato de protocolo ou limites.

## Próxima etapa orientada a medição
Medir mediana/p95 no Windows com vídeo simples, movimento complexo, 1080p, GIF, imagem com áudio, 5 e 10 s. Comparar pipeline atual com intermediário FFV1 de 512 px (uma decodificação de origem), amostra de 1 s em múltiplos trechos e dedup de frames. Aceitar apenas se qualidade e duração preservadas e melhora demonstrada. Não paralelizar múltiplos projetos sem controle de CPU/memória. Testar HTTP Range no navegador e protocolo offline separado. Sem novos envios nem acesso comercial.
