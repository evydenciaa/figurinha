# Auditoria técnica V2 — 28/11/2026

Base 97926452cdb02273f73278457a787f71276dd7eb; CI anterior aprovado: https://github.com/evydenciaa/figurinha/actions/runs/46213331653.

## Evidências
- https://github.com/WhiskeySockets/Baileys/issues/2932 e comentários 7147889617/7151541575: issue aberta; RC14 descarta campo 134, MIME Opus explícito, sem capa de álbum, campo 26 de áudio. Relatos de limites próximos de 1 MB não são especificação.
- https://github.com/oxidezap/whatsapp-rust/pull/2110 (merge): classificação deve usar sticker interno; ausência de mediatype descarta mensagem. Testes locais não rodados pelo autor.
- https://github.com/LLawli/wamux/pull/284 (merge): 3043 testes declarados pelo autor, reprodução real Android, upload de áudio separado com streaming sidecar, integridade dos dois hashes. Web não validado.
- https://github.com/rillmind/wpp-lite/pull/47 (merge): segunda mídia vinculada ao ID; ícone de som, aviso de conteúdo não reconhecido; não testado com figurinha real.
- https://github.com/WhatsApp/stickers/issues/1163: API de terceiros ainda em roadmap, não confundir com Cloud API.
- https://github.com/alkhrzmy/wa-sound-sticker/blob/5ffe38bad5434e94a62b3a5ddc26580c8a8844ff/src/sender.js: aceita webpBuffer/audioBuffer e usa prepareWAMessageMedia, generateWAMessage e relayMessage; upload sequencial, não afirmar paralelo. src/webp.js expõe buildWhatsAppStickerMeta, injectWhatsAppExif e parseWebpInfo; src/wire.js tem patch global e cache por hash com TTL; manter processo isolado. RC13 fixado por ser versão do devDependency upstream, RC14 será candidato de matriz (não atualizar às cegas).
- Google Antigravity App 2.36.0 de 27/11: https://antigravity.google/docs/changelog ; skills: https://antigravity.google/docs/customization-discovery/ . Usar .agents/skills, não workflows legados.

## Mudanças V2
Preflight de SHA-256, codecs, duração, tamanho, dimensões, metadados EXIF associados ao áudio. Envio usa buffers existentes sem recodificar prévia; não depende de MP4. Perfil local conservador 500 KB visual e 256 KB áudio, com reserva de 2048 bytes para EXIF. Lock exclusivo de sessão e registro local de tentativa sem telefone. Uma única tentativa explícita. Diagnóstico de encoders, imagem estática com tpad, map de stream real, formatos de entrada restritos e testes adicionais.

## Pendências
CI novo, testes Windows/GUI e protocolo real; upstream ainda não instalado/testado neste ambiente. A integração não promete estabilidade nem suporte oficial. Testar RC13 e RC14 isoladamente, depois decidir pin e lockfile. Não assumir metadado sound-sha256 obrigatório universal: é convenção do upstream. Validar roundtrip de campo 134, mídia com sidecar, sticker normal inalterado, áudio em iOS/Android, favoritos e encaminhamento. Não conectar conta de produção. Não aumentar limites sem evidência física.

## Novos achados do projeto brasileiro (consulta adicional)
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/issues/6 — ícone de som presente, mas reprodução falhou no Termux/Node 26/FFmpeg 8.1.2. Autor relata êxito em Android/Desktop e pede OGG isolado, lista de encoders, outro remetente e Node 22. Causa ainda não confirmada. Não tratar ícone/ACK como sucesso.
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/pull/10 — merge e release v0.2.0: até 30 s e 1 MB em perfil sonoro. Autor relata até 60 s/1,36 MB num Android, sem iPhone e sem testar bot V2 end-to-end. Manter perfil conservador local até homologar; criar perfil experimental separado apenas após evidência.
- https://github.com/coelhobugado/whatsapp-figurinhas-com-som/pull/7 — atualização por releases, não main. Não implementar auto-update do protocolo durante uso.
- alkhrzmy: listagens de issues/PRs vazias, não há validação comunitária suficiente. haythamasalama: PRs #1/#2 de dependências, não comprovam compatibilidade sonora.

Adicionado comando inspect (sem conexão) e teste offline com Baileys real, upload/relay simulados, campo 134, áudio, sidecar e sticker comum. Não equivale a envio físico. Executar após revisão/instalação do lab; falha de sidecar é gate bloqueante. Não há CI de dependências do lab automático nesta revisão.
