---
name: figurinha-auditoria
description: Auditar e corrigir o motor e o transporte de figurinhas sonoras no Windows sem conectar contas comerciais.
---
1. Leia AGENTS.md, docs/AUDITORIA-V2.md e docs/HOMOLOGACAO.md.
2. Execute git status, npm run doctor e npm test. Corrija regressões antes de modificar UI.
3. Analise o SHA upstream e as issues/PRs referenciadas; compare RC13 e RC14 somente em ambiente isolado. Não substitua transporte por MP4.
4. Execute testes offline de EXIF, hash, MIME, sidecar, wrapper e sticker comum; valide no navegador arquivos reais e biblioteca.
5. Somente com ação explícita do operador, use número secundário e destino autorizado para teste único. Não envie automaticamente após reconexão.
6. Registre evidência por gate, não declare reprodução pelo ACK. Commit pequeno, sem data/, logs, QR ou credenciais.

No laboratório, após auditar dependências, execute npm run check e npm run inspect -- ID antes de pedir conexão. Se streamingSidecar faltar, bloqueie homologação e investigue. Não amplie limites a partir de um único relato Android.
