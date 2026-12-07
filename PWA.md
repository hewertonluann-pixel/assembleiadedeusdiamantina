# PWA — Assembleia de Deus Ministério de Diamantina

O site público é um Progressive Web App (PWA) instalável em navegadores compatíveis. A implementação mantém o site estático em HTML, CSS e JavaScript e acrescenta os recursos mínimos necessários para instalação e uso offline parcial.

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `manifest.webmanifest` | Nome, cores, rota inicial, modo standalone e ícones do aplicativo. |
| `service-worker.js` | Cache do app shell, fallback offline das páginas públicas e limpeza de versões antigas. |
| `js/pwa.js` | Registro do service worker em HTTPS ou localhost e atualização controlada. |
| `icons/icon-192.png` | Ícone principal para instalação em 192×192 px. |
| `icons/icon-512.png` | Ícone principal para instalação em 512×512 px. |

## Escopo do offline

O service worker mantém no cache a estrutura principal da home, da listagem de congregações e do perfil de congregação, além dos arquivos estáticos necessários ao layout. Se o visitante estiver sem conexão, essas páginas podem abrir com o conteúdo HTML previamente armazenado.

Os dados do Firebase Firestore, as imagens hospedadas no Firebase Storage, o YouTube, a rádio ao vivo e os demais serviços externos continuam dependendo de conexão. O service worker não intercepta requisições para outros domínios nem tenta inventar dados offline.

## Atualizações

A versão do cache é definida no início de `service-worker.js` por `CACHE_VERSION`. Quando arquivos estruturais forem alterados de maneira importante, incremente esse valor, por exemplo de `ad-diamantina-pwa-v1` para `ad-diamantina-pwa-v2`. Na próxima abertura, o navegador instala o novo cache e remove a versão anterior.

## Instalação

Em navegadores compatíveis, abra o site publicado em HTTPS e use a opção **Instalar aplicativo**, **Adicionar à tela inicial** ou equivalente no menu do navegador. No Android, a opção normalmente aparece no menu do Chrome. No computador, ela costuma aparecer como um ícone de instalação na barra de endereço ou no menu do navegador.

No iPhone e iPad, abra o site no Safari, toque em **Compartilhar**, escolha **Adicionar à Tela de Início** e confirme. O Safari utiliza o `apple-touch-icon` configurado no HTML.

## Ícone da aba e ícone instalado

O favicon da aba pode ser alterado pelo painel em **Imagens do Site → Ícone da Aba (Favicon)**. Esse upload atualiza o campo `site/imagens.favicon` e as páginas públicas passam a usar a URL configurada.

O mesmo upload também gera automaticamente versões quadradas em `img/favicon-192.png` e `img/favicon-512.png`, registradas nos campos `site/imagens.favicon192` e `site/imagens.favicon512`. O manifest prioriza essas versões do Firebase Storage para o ícone do aplicativo instalado e mantém os arquivos versionados em `icons/` como fallback. Depois de trocar o ícone, o usuário deve atualizar ou reinstalar o PWA para que o sistema operacional substitua o ícone já armazenado.

## Requisitos

A instalação depende de o site estar publicado em HTTPS, de o manifest estar acessível e de o navegador oferecer suporte a PWAs. O endereço publicado do projeto atende ao requisito de HTTPS: <https://assembleia-de-deus-diamantina.onrender.com/>.

Para referências gerais sobre os padrões usados, consulte a documentação do [Web App Manifest](https://developer.mozilla.org/en-US/docs/Web/Manifest) e de [Service Workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API).

## Notificações push da tarja de avisos

O botão de sino da tarja é opt-in: o visitante precisa ativá-lo em cada dispositivo e conceder a permissão do navegador. O controle aparece apenas em navegadores compatíveis e depois que uma chave pública VAPID válida for configurada em `js/push-notifications.js`. O cancelamento remove a assinatura deste dispositivo. A assinatura e o token ficam na coleção privada `pushSubscriptions`; as regras Firestore não permitem leitura pública desses registros.

Para habilitar o recurso, configure Firebase Cloud Messaging para Web e gere/obtenha o par de chaves Web Push (VAPID). Coloque **somente a chave pública** em `VAPID_PUBLIC_KEY` no módulo; nunca publique a chave privada. A configuração do Firebase usada pelo SDK já está em `service-worker.js`. A URL `/firebase-messaging-sw.js` não é necessária: o app entrega o service worker registrado existente (`/service-worker.js`) ao FCM.

O envio em segundo plano é feito por Cloud Functions em `functions/`. As Functions reavaliam as mesmas fontes da tarja (configuração da home, agenda e programação das congregações) quando esses documentos mudam, quando o visitante ativa a assinatura e diariamente às 00:05 no fuso `America/Sao_Paulo`. Se houver avisos elegíveis naquele momento, uma notificação data-only é enviada mesmo quando a página/PWA está fechada, desde que o navegador/OS permita push. A deduplicação registra cada item por assinatura, aviso e data local; o `tag` também substitui a notificação anterior daquele dia em vez de acumular várias.

A implantação das Cloud Functions/agendamento exige o plano Firebase Blaze e um projeto Firebase autenticado/configurado. Isso pode gerar cobrança conforme uso e região; FCM não cobra por mensagem, mas os serviços de execução/agendamento podem ter custos. Este repositório contém o código, mas não habilita faturamento nem publica as Functions automaticamente. Configure a retenção TTL da coleção `pushDeliveries` para o campo `expiresAt` para limpeza adicional; há também uma limpeza agendada limitada no código.

Push na Web requer HTTPS e suporte do navegador. O suporte varia por navegador e sistema operacional; no iPhone/iPad, notificações Web Push são restritas a versões compatíveis do iOS e normalmente exigem que o site tenha sido adicionado à Tela de Início. A permissão do navegador não deve ser solicitada automaticamente, apenas após ação explícita do visitante.
