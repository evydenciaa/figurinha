# Referências técnicas verificadas em 28/11/2026

- https://github.com/alkhrzmy/wa-sound-sticker/tree/5ffe38bad5434e94a62b3a5ddc26580c8a8844ff — API sendSoundSticker, codec em memória, MIT conforme upstream; revisar código e dependências.
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som — compressão e formato experimental.
- https://github.com/WhiskeySockets/Baileys/issues/2932 — campos de protocolo novos, sem garantia de estabilidade.
- https://github.com/WhatsApp/stickers/issues/1163 — integração oficial em discussão.
- https://github.com/haythamasalama/sound-sticker-maker — referência de interface.
- https://antigravity.google/docs/skills e https://antigravity.google/docs/migration/workflows-to-skills — organização atual .agents/skills.
- https://developer.z-api.io/message/send-message-sticker e https://developer.z-api.io/message/forward-message — criação sonora não confirmada.

O núcleo deste repo é original, não incorpora código de extensões não comerciais. O adaptador opcional usa API upstream com dependência Git fixada; validar instalação e licença antes do uso. Não confundir limites internos de 500 KB com especificação universal para sound stickers.
