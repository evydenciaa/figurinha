# Gates de homologação

| Gate | Estado inicial |
|---|---|
| FFmpeg e FFprobe no Windows | A executar |
| Teste automatizado de conversão | A executar |
| Imagem + áudio, GIF, vídeo sem som, recorte | A executar |
| UI real, persistência e arquivos baixados | A executar |
| Upstream experimental instalado e auditado | A executar |
| Reprodução iOS e Android em conta secundária | A executar |
| Favoritos e encaminhamento | A executar |
| Z-API preserva áudio no encaminhamento | Não confirmado |

## Experimento nativo
Leia integrations/whatsapp/README.md. Use uma conta secundária e destinatário que consentiu. Salve versões, hash, duração e ID redigido da mensagem, sem telefone nem credencial. Compare o áudio reproduzido com a prévia. Falha não autoriza retry automático. O adaptador usa prévia MP4 recodificada pelo upstream; não promete preservar bit a bit o WebP local.

## V2
CI V1 aprovado. CI V2 e Windows ainda pendentes. Validar hash/EXIF antes do envio, bloqueio por arquivo adulterado e áudio externo curto. A prévia MP4 não é mais utilizada pelo adaptador. A preparação WebP injeta EXIF em memória, portanto o hash final visual difere do original; áudio deve manter o mesmo SHA-256.
