# Agente Evydência Figurinha

Objetivo: editor local Windows para produzir figurinhas com som com operação simples. Comece com npm run doctor e npm test. Não reescreva o núcleo sem necessidade.

- Node 22+, FFmpeg/FFprobe; editor sem dependências npm. Arquivos do usuário apenas em data/, nunca commitá-los.
- Manter servidor em 127.0.0.1, validar tipos/tamanhos, não executar comandos via shell com entrada do usuário, não aceitar URLs remotas.
- Preserve separação entre conversão, interface, biblioteca, MCP e transporte experimental.
- WebP + Ogg não é entrega nativa. Não simule envio nem marque homologado sem reprodução real em iPhone e Android.
- Nunca conecte número comercial, dispare lote, importe contatos, registre QR/credenciais ou acesse CRM de produção. Envio de teste individual exige destinatário autorizado e ação explícita.
- Verifique licenças e fixe SHA/lockfile de dependências experimentais; não copie código de licença não comercial.
- Rode testes com arquivos sintéticos e teste a UI no navegador; documente versões, erros e evidências em docs/HOMOLOGACAO.md. Não declare 100% funcional se algum gate faltar.
- Referências: docs/UPSTREAM.md. Priorize corrigir falhas reais, não criar arquitetura excessiva.

## Revisão V2
Leia docs/AUDITORIA-V2.md e docs/ANTIGRAVITY.md. Use /figurinha-auditoria. Preserve envio direto de buffers validados; não reintroduza recodificação do MP4. Não confunda CI local com homologação de protocolo.

## Revisão V3
Leia docs/AUDITORIA-V3.md. Priorize medir timings e tentativas antes de trocar o pipeline; preserve início de áudio zero, limite conservador e espera por ambos os workers antes de limpar arquivos. Não declarar ganho percentual sem benchmark.

Use `npm run bench -- 3` para medir o motor em fixtures sintéticas. Preserve upload binário e compatibilidade JSON legada. Não use redução teórica de bytes como benchmark de latência.

## Primeira instalação
Use /figurinha-primeira-execucao e docs/PRIMEIRA-EXECUCAO.md. Rode npm run verify antes de alterações maiores. Use npm run launch para abrir editor Windows e npm run smoke para fluxo HTTP isolado. Não matar serviço de terceiros nem reinstalar dependências válidas. Priorize o primeiro envio sonoro autorizado, não reescreva UI antes de verificar transporte.

## Chroma / Noel
Leia docs/NOEL-CHROMA.md. Preserve toda a fala com fitWhole (original, início zero), use cor calibrada e não corte gestos. Verifique pixels alfa de todos os quadros, hash ANMF antes/depois EXIF, duração e som. Não versionar mídia do usuário. Teste individual autorizado somente.
