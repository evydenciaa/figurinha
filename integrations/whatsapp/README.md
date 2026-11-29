# Laboratório de envio nativo (opcional)

Não é necessário para o editor. Biblioteca e protocolo não oficiais; instalação e reprodução ainda não verificadas neste projeto. Use exclusivamente número secundário e destinatário autorizado. O upstream está fixado por SHA, Baileys por versão RC13. Antes de instalar, audite scripts/dependências, gere e revise lockfile. Não compartilhe QR nem data/wa-test-auth. Não há envio em lote.

No PowerShell, nesta pasta: npm install; npm audit; $env:WA_TEST_RECIPIENT = '55...' (número autorizado); node send.mjs ID_DO_PROJETO 55... --confirm-test. Escaneie o QR somente na conta de teste. Confirme o som no aparelho. A prévia MP4 será recodificada pelo upstream. Se falhar, pare e investigue, sem repetir automaticamente. Não use Z-API comercial nesta etapa.
