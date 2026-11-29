# Gates de homologação

Última atualização: **29/11/2026** (Windows 11 Pro `10.0.26200`, Intel Core i7-7700HQ 4c/8t, 32 GB RAM, Node `v24.22.1`, FFmpeg/FFprobe `9.0.2-full_build` Gyan.FFmpeg, base `5b38687`).

| Gate | Estado comprovado | Evidência resumida |
|---|---|---|
| FFmpeg e FFprobe no Windows | **Aprovado** | `npm run doctor` OK (`libwebp_anim`, `libopus`, `libx264`, `aac`) |
| Teste automatizado de conversão | **Aprovado** | `npm run verify`: **14/14** testes + `smoke` HTTP (1,10 s) |
| Imagem + áudio, GIF, vídeo sem som, recorte, volume e texto PNG | **Aprovado** | Coberto por `test/engine.test.mjs`, `test/regression.test.mjs`, `test/performance.test.mjs`, `test/studio-ux.test.mjs` |
| UI real, persistência, favoritos, renomear, excluir e downloads | **Aprovado** | Validado no navegador em `http://127.0.0.1:8787` sem erros de console |
| Transporte WhatsApp auditado e validado offline | **Aprovado** | `integrations/whatsapp/transport.mjs` (`@whiskeysockets/baileys@7.0.0-rc14`, `npm audit`: 0 vulnerabilidades, `npm run check`: 2/2 — campo 134, campo 26, `audio/ogg; codecs=opus`, `streamingSidecar` simples e >64 KiB, EXIF `0x5741`, `sound-sha256`, `deviceSentMessage`, sticker comum) |
| Primeiro envio real em conta secundária autorizada | **Parcialmente confirmado** | Disparo único em 29/11/2026 (`ID …B022BF`, WebP 376 KB + Opus 38 KB + sidecar 10 B); operador confirmou que *"chegou o sticker com áudio no número de destino"*. Pendente confirmar explicitamente reprodução auditiva em **ambos** Android e iPhone |
| Favoritos e encaminhamento nativo preservando áudio | **Pendente de confirmação física** | Ainda não reportado pelo operador após o primeiro recebimento |
| Z-API preserva áudio no encaminhamento | **Não confirmado** | Fora do escopo comercial; não testado |
| MCP local no Antigravity (`src/mcp.mjs`) | **Aprovado** | Configurado em `~/.gemini/config/mcp_config.json`; handshake JSON-RPC (`initialize`, `tools/list`, `health`, `list_projects`) validado via stdio |

## Benchmark Windows (`npm run bench -- 3`)
Hardware: Intel Core i7-7700HQ @ 2.80 GHz (8 threads), 32 GB RAM, Node `v24.22.1`, FFmpeg `9.0.2`.

| Perfil | Mediana inicial | Mediana final | p95 final | Tentativas | Tamanho WebP | Tamanho Opus |
|---|---:|---:|---:|---:|---:|---:|
| `720p-5s` | 1.655 ms | 1.996 ms | 2.188 ms | 1 (`15 fps`) | 470 KB | 38 KB |
| `720p-10s` | 6.129 ms | 7.136 ms | 7.785 ms | 3 (`10 fps`) | 438 KB | 80,5 KB |
| `image-audio-5s` | 860 ms | 958 ms | 958 ms | 1 (`15 fps`) | 0,5 KB | 43,7 KB |

Observação de gargalo: em `720p-10s`, ~88% do tempo ocorre em `visualMs` devido às 3 passagens da escada adaptativa WebP. `audioMs` (~150–190 ms) roda em paralelo e não bloqueia o caminho crítico.

## Auditoria e evolução do transporte nativo (29/11/2026)
- O diagnóstico inicial com `alkhrzmy/wa-sound-sticker` (`5ffe38bad5`) + Baileys `7.0.0-rc13` falhou dois pontos reais no gate offline:
  1. `preflight.mjs` usava `Math.ceil(duration)` sobre áudio Opus com pre-skip (`2,0065 s` → `3 s` em vez de `2 s`; `5,0065 s` → `6 s` em vez de `5 s`). Corrigido para `Math.round(duration)`.
  2. Nem `alkhrzmy/wa-sound-sticker` nem `prepareWAMessageMedia` do Baileys (`rc13` e `rc14`) geravam `audioMessage.streamingSidecar`, bloqueando o gate de protocolo.
- `open-wa/wa-automate-nodejs` (`v5.15.0`) tinha a issue aberta `#3594` (envio sem áudio por ausência de `WAWebSoundStickerAudioValidation`); descartado como transporte primário.
- Substituído o adaptador experimental no laboratório por `integrations/whatsapp/transport.mjs` (MIT-limpo, sem `sharp` nem dependência Git sem hash de integridade), fixando `@whiskeysockets/baileys@7.0.0-rc14` e `qrcode@1.5.4` com lockfile revisado e gerador `createStreamingSidecar()` validado sobre `iv || ciphertext || mac10` em janelas de 64 KiB.
- Criada ponte isolada `integrations/whatsapp/bridge.mjs` e seção **4. Envio WhatsApp (Conta Secundária)** na interface web, mantendo o núcleo do editor sem dependências npm e sem recodificar `preview.mp4`.

## Experimento nativo (registro sanitizado)
- Data/hora UTC: `2026-11-29T14:20:17Z`
- Projeto: `Teste Sintetico 5s` (`5 s`, Opus mono 48 kHz PTS `0`, WebP `376.078 B` com EXIF `0x5741` + `sound-sha256`, áudio `38.198 B`, `streamingSidecar` `10 B`)
- Conta remetente: secundária autorizada (redigida)
- Destinatário: número autorizado (redigido)
- ID redigido da mensagem: `…B022BF`
- Retorno do operador: *"chegou o sticker com áudio no número de destino"*
- Pendências para homologação 100% fechada: confirmar explicitamente reprodução do som ao toque em **Android e iPhone**, sincronia, **favoritos** e **encaminhamento preservando áudio**.

## Papai Noel real — atualização
Veja docs/NOEL-CHROMA.md. Teste de conversão independente executado com mídia real; CI desta alteração e reprodução física do Papai Noel ainda precisam de confirmação. Não confundir primeiro envio sintético com homologação deste arquivo.

Primeiro CI chroma aprovado (986d9bc). Novo perfil visual preferencial 8 fps/q20/320, testado independentemente com o Noel real: 437.978 B, 79 quadros, 9.875 ms, transparência pixel a pixel por Pillow. Áudio 61.427 B, 9,9065 s, PTS 0. Consulte NOEL-CHROMA.md. CI do ajuste final e envio no aparelho ainda devem ser verificados.
