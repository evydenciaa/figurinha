# Primeira execução Windows — Antigravity

## Clone e abertura
Escolha uma pasta de projetos local gravável (sugestão %USERPROFILE%\Documents\Projetos). Se já existir figurinha, inspecione git status/origin, não sobrescreva. Clone https://github.com/evydenciaa/figurinha.git e abra a pasta raiz no Antigravity. Use /figurinha-primeira-execucao. Docs oficiais: https://antigravity.google/docs/skills e https://antigravity.google/docs/customization-discovery/.

## Gate 1 — ambiente
git --version; node --version; npm --version; ffmpeg -version; ffprobe -version. Preferir Node 22 LTS já validado no CI. Se ausente, verificar pacotes winget (OpenJS.NodeJS.LTS, Gyan.FFmpeg, Git.Git); não reinstalar ferramentas válidas. Após instalação atualizar PATH/reabrir terminal. Não desabilitar ExecutionPolicy global. Núcleo não precisa npm install.

## Gate 2 — editor real
npm run verify (doctor, unit/integration tests, smoke HTTP com servidor temporário, fixture sintética, upload binário/JSON, Range, áudio PTS zero e persistência após reinício). Smoke não usa biblioteca do operador nem WhatsApp. npm run bench -- 3. Guardar relatório em data/ (ignorado). npm run launch ou start.cmd: reutiliza instância identificada, abre navegador Windows, mantém servidor em loopback. Testar Chrome/Edge real: arrastar MP4, gerar 5s com áudio, ouvir prévia e OGG, buscar biblioteca, testar imagem + áudio externo, GIF, sem som. Se porta 8787 ocupada por outro app, escolha outra porta explicitamente, não mate processos desconhecidos.

## Gate 3 — envio sonoro
O transporte já existe em integrations/whatsapp. Leia README local, docs/AUDITORIA-V2.md e docs/HOMOLOGACAO.md. Audite dependências e lockfile; instale somente no laboratório. Rode npm run check; corrija assinatura, hash, EXIF, MIME, sidecar e wrapper sem enfraquecer asserts. npm run inspect -- ID_DO_PROJETO. Só após gates verdes e autorização explícita, use número secundário e destino autorizado; o operador escaneia o QR. Verifique áudio efetivo no Android/iPhone. Não repita envio incerto. Se Baileys falhar, investigue OpenWA e Wamux em ambiente separado, não instale Evolution API inteira sem necessidade. Z-API forward ainda não confirmado; não tocar CRM.

## Gate 4 — relatório
Registre versões, commit, testes, timings, estado da UI e evidências de reprodução, com pendências reais. Não commitar arquivos pessoais, QR, sessão ou credenciais. Atualize docs/HOMOLOGACAO.md com dados sanitizados. Se enviar ao GitHub, somente código/documentação/testes e diffs revisados. Não declare 100% funcional pelo CI.
