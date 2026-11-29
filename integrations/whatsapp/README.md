# Laboratório de envio nativo (isolado)

Transporte WhatsApp isolado do editor principal (que permanece sem dependências npm). Utiliza protocolo não oficial via `@whiskeysockets/baileys@7.0.0-rc14` com codec local em `transport.mjs` (MIT, sem dependência nativa `sharp` e sem dependências Git sem hash de integridade).

Use exclusivamente **conta secundária autorizada** e **destinatário autorizado**. Não compartilhe QR nem `data/wa-test-auth/`. Não há envio em lote nem reenvio automático.

## Arquitetura do transporte (`transport.mjs` + `bridge.mjs`)
- Reutiliza diretamente `sticker.webp` e `sound.ogg` validados em `preflight.mjs` (nunca recodifica `preview.mp4`).
- Injeta bloco EXIF WhatsApp `0x5741` com `sound-sha256` em memória (puro JS, sem `sharp`).
- Faz upload paralelo do WebP animado (`512×512`) e do áudio (`audio/ogg; codecs=opus`, mono 48 kHz, PTS zero).
- Gera `streamingSidecar` verificado (HMAC-SHA256 truncado de 10 bytes por janela de 64 KiB sobre `iv || ciphertext || mac10`, conferido via `timingSafeEqual` contra `fileEncSha256`).
- Codifica envelope Protobuf campo `134 -> 1 -> 26 (StickerMessage)` com campos `24=0`, `25=emoji` e `26=AudioMessage`, preservando `mediatype="sticker"` na stanza e mantendo figurinhas convencionais (campo `26`) inalteradas.
- Exposto na interface web por meio do processo filho isolado `bridge.mjs` (gerenciado sob demanda via `src/wa-client.mjs`).

## Instalação e diagnóstico offline (sem conta ou QR)
Nesta pasta (`integrations/whatsapp/`):
```powershell
npm install
npm audit
npm run check
npm run inspect -- ID_DO_PROJETO
```

## Uso pela interface web (recomendado)
Abra o aplicativo (`npm run launch` ou `start.cmd`), acesse `http://127.0.0.1:8787`, role até **4. Envio WhatsApp (Conta Secundária)**, confirme conta secundária, escaneie o QR Code na tela, execute o diagnóstico de transporte e realize o envio único individual.

## Uso opcional via terminal
```powershell
$env:WA_TEST_ACCOUNT = 'secondary'
$env:WA_TEST_RECIPIENT = '55...'
node send.mjs ID_DO_PROJETO 55... --confirm-test
```
Se uma tentativa ficar incerta, confira o aparelho receptor antes de qualquer nova ação. Nunca trate retorno HTTP ou `messageId` como prova de reprodução sonora.
