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

## Papai Noel real — homologação e otimização (29/11/2026)
Veja [docs/NOEL-CHROMA.md](NOEL-CHROMA.md). Mídia real de origem (`noelsticker.mp4`, `1920×1080`, 24 fps, 262 quadros, `10,92 s`, H.264 + AAC 48 kHz) mantida apenas localmente em `data/inbox/` (nunca versionada).

### Rodada 1 — Envio real validado (perfil base `07988d5`)
- **Conversão Windows (FFmpeg 9.0.2, i7-7700HQ):** `2,92 s` (1ª tentativa, `8 fps / 320 px / q20 / c3`, `speed: 1,103×` → `9,9 s`, `#12C424`, tolerância `0.16`, suavidade `0.06`, despill verde, `Preservar`).
- **Mídia gerada:** WebP transparente `437.978 B` (`438.218 B` com EXIF `0x5741` + `sound-sha256`, `79` quadros, `9,875 s`, `hasAlpha: true`, `ANMF frameHash` idêntico antes e depois do EXIF) + Opus mono 48 kHz `61.279 B` (`9,9065 s`, PTS `0`, gargalhada final preservada).
- **Validação forense (`scripts/verify-alpha.py` + fundos claro/escuro):** `valid: true` nos 79 quadros (`minTransparentPixels: 211.288`, `minOpaquePixels: 40.097`, `greenResidualPixels: 0`, `framesTouchingEdges: 0`).
- **Envio real individual (UTC `2026-11-29T15:33:18Z`):** conta secundária autorizada (redigida) → destinatário autorizado (redigido), `ID …6D654B`, `streamingSidecar: 10 B`.
- **Retorno do operador:** *"Sim deu certinho"* (figurinha transparente com áudio funcionou no receptor), observando que o personagem ocupava pouco do quadrado por causa das margens do 16:9.

### Rodada 2 — Otimização `chromaAutoCrop` multi-quadro e prévia sincronizada
- Implementado `detectChromaCrop()` em `src/engine.mjs` (`fps=12`, `alphaextract`, `cropdetect=limit=8:round=2:reset=1` agregando `min/max` sobre todos os quadros + 2,5% de folga segura) e escada dedicada `6 fps / 320 px / q20 / c4` na 1ª tentativa.
- **Resultado medido no `noelsticker.mp4`:** crop fixo `1680×1066` (de `1920×1080`), tempo total `4,24 s` (`cropMs: 1.169`, `visualMs: 1.462`, `audioMs: 291`, `previewMs: 1.413`, 1 tentativa), WebP **`390.150 B`** (`390.390 B` com EXIF), Opus **`61.279 B`**, `59` quadros (`9,832 s`).
- **Ocupação e segurança de bordas:** união `491 × 319 px` (`95,9%` da largura útil, `minOpaquePixels` subiu de `40.097` para `52.632` = **+31% de área do personagem**), `framesTouchingLeftRightTop: 0/0/0` (nenhum dedo ou gesto cortado) e `scripts/verify-alpha.py` + `npm run inspect` aprovados.
- **Interface:** adicionada alternância de fundo (`Quadriculado`, `WhatsApp Claro`, `WhatsApp Escuro`) e reprodução sincronizada do WebP transparente com `sound.ogg`.
- **Pendências para fechamento 100% multiplataforma:** confirmação explícita no receptor de compatibilidade em **ambos Android e iPhone**, salvamento em **favoritos**, **encaminhamento preservando áudio e transparência**, e teste de envio opcional da versão otimizada (`Enquadrado`) já pronta na biblioteca.
