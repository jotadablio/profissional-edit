# Profissional Edit: venda de créditos de edição de vídeo

O site virou um sistema de compra de serviço:

- **Landing A** em `/` e **B** em `/b/`, com título adaptável ao anúncio (`?v=`) e os pacotes de créditos.
- **Contas sem senha:** o cliente entra com o e-mail e um código de 6 dígitos (`/entrar/`).
- **Créditos (planilha de precificação):** avulso R$ 59 e pacotes de 10 (R$ 490), 20 (R$ 860), 30 (R$ 1.140), 50 (R$ 1.700) e 100 (R$ 2.990), pelo Mercado Pago. Também dá para comprar a quantidade exata do vídeo (`EXATO_MIN` em `src/lib/credits.js`), com o valor por crédito do maior pacote já alcançado: 12,3 créditos = 12,3 × R$ 49; abaixo de 10, R$ 59 por crédito. Validade de 6 meses.
- **Pedido guiado:** tipo de vídeo (curto 1 crédito, médio de até 5 min 4, YouTube de até 10 min 7), minutos extras, adicionais em créditos fracionados (PiP, B-roll, legendas dinâmicas, tela dividida, motion, cards, consultoria), personalização (formato, fonte, cor, chamada) e arquivos extras. O total aparece antes de enviar e o servidor recalcula.
- **Área do cliente** (`/conta/`): saldo, enviar novo vídeo, acompanhar, baixar o vídeo pronto, recibos das compras.
- **Painel da equipe** (`/admin/`): fila de edição, baixar original, subir a entrega, avisar no WhatsApp, clientes, vendas, dar créditos de cortesia/teste.
- **Exclusão automática** dos vídeos em 7 dias (cron diário às 3h de Brasília).
- **Pixel do Meta:** PageView, ViewContent, InitiateCheckout e Purchase.

Hospedagem: Cloudflare Workers (grátis), com D1 (banco de dados) e R2 (vídeos).

---

## Estrutura

```
public/
  a/index.html               opção A: a página inicial, com vídeos reais no fundo, antes e depois e catálogo de formatos
  midia/                     vídeos da opção A: l/ (trechos em loop), p/ (capas), v/ (vídeos completos)
  b/index.html               opção B: mesma identidade (preto, verde e branco), outra estrutura e outro texto
  _redirects                 qual opção (A ou B) aparece na página inicial: uma linha
  montar/                    monta o vídeo (formato, tipo, adicionais, fonte, cor), prévia, total de créditos e pacote recomendado
  entrar/                    criar conta (e-mail + senha, código só no 1º acesso), entrar com senha, esqueci a senha
  conta/                     área do cliente;  conta/novo/ envio do vídeo;  conta/recibo/ recibo imprimível
  admin/                     painel da equipe (senha ADMIN_TOKEN)
  obrigado/                  redireciona links antigos para /conta/
  assets/config.js           ID do Pixel
  assets/app.css, app.js     estilo e funções da área do cliente
  assets/envio.js            envio do vídeo em partes de 25 MB
  assets/montagem.js         conta de créditos no navegador (igual a lib/catalogo.js) e escolha salva entre as páginas
  assets/previa.js           prévia animada do estilo (proporção, fonte, cor, chamada, camadas dos adicionais)
  assets/carrossel.js        carrossel de modelos da página inicial
  assets/telas.js            rolagem por telas no computador (uma rolada = uma seção) e encaixe suave no celular
  assets/modelos.json        os modelos do carrossel (título, descrição do estilo, vídeo, configuração)
  modelos/                   coloque aqui os vídeos de exemplo dos modelos
src/
  worker.js                  rotas /api/* e o cron de limpeza
  handlers/                  checkout, webhook, entrar, conta, admin
  lib/db.js                  tabelas (criadas sozinhas) e pedidos
  lib/credits.js             pacotes, saldo, débito (em centésimos de crédito), devolução, cortesia
  lib/catalogo.js            tipos de vídeo, adicionais e cálculo do custo de cada pedido
  lib/auth.js                senhas (PBKDF2 + pepper), códigos, limite de tentativas e sessões
  lib/payments.js            pagamento do Mercado Pago -> créditos
  lib/files.js               R2, envio em partes, links assinados, e-mail
  lib/cleanup.js             limpeza diária
  lib/midia.js               entrega os vídeos de /midia/ em pedaços (Range)
tests/run.mjs                testes com D1, R2, Mercado Pago e Resend simulados (node tests/run.mjs)
wrangler.jsonc               configuração e valores públicos
```

## Como funciona a compra

1. O visitante escolhe um pacote ou um modelo na página inicial → `/montar/`, onde monta o vídeo, vê a prévia, o total de créditos e o pacote recomendado (o menor que cobre). O botão de compra leva a `/api/checkout?pacote=10`. Sem conta, vai para `/entrar/` (aba "Criar conta": e-mail + senha, código de 6 dígitos só para confirmar o e-mail) e volta sozinho para o pagamento.
2. O Mercado Pago cobra e volta para `/conta/?compra=...`. A conta confere o pagamento direto na API e libera os créditos. O webhook faz o mesmo se o cliente fechar a aba (nunca credita duas vezes).
3. Estorno ou contestação no Mercado Pago cancelam os créditos que sobraram daquela compra.
4. O crédito só é descontado quando o envio do vídeo termina. Cancelar o pedido no painel devolve o crédito.
5. As escolhas feitas em `/montar/` ficam salvas no navegador: a conta mostra "Seu vídeo montado está salvo" e `/conta/novo/` já abre preenchido.

## Login

- Cadastro: e-mail + senha → código no e-mail (vale 10 min) → conta criada e logada. Nos próximos acessos, só e-mail e senha.
- Esqueci a senha: código no e-mail + nova senha.
- Contas antigas (criadas por código ou pelo **Dar créditos** do painel) não têm senha: ao tentar entrar, o site manda um código para criar a senha.
- 8 senhas erradas em 15 minutos bloqueiam aquele e-mail por 15 minutos.
- As senhas usam PBKDF2-SHA256 com 50 mil iterações (limite de CPU do plano grátis dos Workers). No plano pago (US$ 5/mês), suba `PBKDF2_ITERS` em `src/lib/auth.js` para 300 mil: as senhas antigas são atualizadas sozinhas no próximo login.

## Identidade visual e abertura

- Marca da Opção 1 do manual ("O corte"): `public/assets/simbolo.svg`, no tema Neon (preto, verde e branco) em todas as páginas, inclusive na opção B. Os ícones (favicon, apple-touch, icon-512) saem do mesmo desenho. Se a votação escolher a Opção 2, troque esses arquivos e a animação.
- `public/assets/splash.js`: abertura com a animação da marca (o losango entra, a lâmina corta, as metades saltam, surge o nome e a logo vai para o cabeçalho). Aparece uma vez por sessão nas opções A e B e na conta logo depois do login. Toque ou tecla pula; quem pede menos movimento no celular não vê. Para ver de novo: `?splash=1`; para não ver: `?nosplash`.

## Vídeos da opção A

- Tudo está em `public/a/index.html`. A lista `VID` é o carrossel "Vídeos que a gente editou"; `GRUPOS` são os formatos.
- O carrossel toca no próprio card: parado, mostra o trecho mudo de `l/`; no play, entra o vídeo inteiro de `v/`, com som. O navegador guarda os vídeos por 1 dia; com um nome novo a troca aparece na hora.
- Preços e pacotes vêm de `/api/pacotes`. O botão "Montar este vídeo" salva os formatos e o cliente continua em `/montar/`.

## Vídeos de exemplo dos modelos (/montar/ e opção B)

1. Exporte cada exemplo em MP4 (H.264, sem áudio ou com áudio, 720p, 10 a 20 segundos, até ~8 MB; o limite da Cloudflare é 25 MB por arquivo) e uma capa .jpg do primeiro quadro.
2. Salve em `public/modelos/` (ex.: `reels-dinamico.mp4` e `reels-dinamico.jpg`).
3. Em `public/assets/modelos.json`, preencha `video` e `poster` do modelo (ex.: `"/modelos/reels-dinamico.mp4"`). Sem vídeo, o carrossel mostra a prévia animada.
4. Para criar, mudar ou tirar modelos, edite o mesmo arquivo. `config` usa os ids do catálogo (tipo, formato, fonte, cor, chamada, adicionais) e define o preço mostrado no carrossel.

## Configuração na Cloudflare

**Recursos** (uma vez):
- R2: bucket `profissional-edit-videos`.
- D1: banco `profissional-edit`. Copie o *Database ID* para `database_id` em `wrangler.jsonc`.

**Segredos** (Workers & Pages > profissional-edit > Settings > Variables and Secrets, tipo **Secret**):

| Segredo | Para quê |
|---|---|
| `MP_ACCESS_TOKEN` | Mercado Pago (produção: `APP_USR-...`) |
| `MP_WEBHOOK_SECRET` | assinatura do webhook |
| `APP_SECRET` | texto aleatório com 32+ caracteres (assina códigos de login e links). Não troque depois |
| `ADMIN_TOKEN` | senha do painel `/admin/` (12+ caracteres) |
| `RESEND_API_KEY` | e-mails (códigos de login, aviso de vídeo pronto). Precisa de domínio |
| `NOTIFY_EMAIL` | e-mail da equipe que recebe aviso de vídeo novo |

**Valores públicos** em `wrangler.jsonc` > `vars`:
- `PACOTES`: `id:créditos:preço` separados por vírgula. Hoje `1:1:59,10:10:490,20:20:860,30:30:1140,50:50:1700,100:100:2990`. A landing lê daqui.
- Consumo de créditos por tipo e adicional: `src/lib/catalogo.js` (em centésimos: 25 = 0,25 crédito).
- `CREDITO_DIAS`: validade dos créditos (180).
- `LOGIN_CODIGO_NO_PAINEL`: `"1"` enquanto não houver domínio. O código de login aparece no painel em vez de ir por e-mail. Mude para `"0"` depois de configurar o Resend.
- `EMAIL_FROM`: remetente com o domínio verificado no Resend.
- `VENDEDOR_NOME` e `VENDEDOR_DOC`: nome e CPF/CNPJ no recibo.
- `KEEP_DAYS`, `DELIVERY_HOURS`: guarda dos arquivos e prazo exibido. Limites de duração e tamanho ficam por tipo em `src/lib/catalogo.js`.

## Domínio e e-mail (quando registrarem)

1. Registre o domínio (Registro.br para `.com.br`).
2. Na Cloudflare, **Add a domain** e troque os servidores DNS no Registro.br pelos que a Cloudflare indicar.
3. No Worker: **Settings > Domains & Routes > Add > Custom domain**.
4. No Resend: **Domains > Add domain**, e crie na Cloudflare os registros DNS que ele pedir. Crie uma API key.
5. Cadastre `RESEND_API_KEY` e `NOTIFY_EMAIL`, ajuste `EMAIL_FROM` e mude `LOGIN_CODIGO_NO_PAINEL` para `"0"`.
6. No Mercado Pago, troque a URL do webhook para o novo domínio.

## Operação do dia a dia

1. Vídeo novo aparece em **/admin/ > Para editar** (e por e-mail, com `NOTIFY_EMAIL`).
2. **Baixar original** → **Marcar em edição** → edite e revise → **Enviar vídeo editado**.
3. O cliente vê o botão de download na conta. Use o botão **WhatsApp** do pedido para avisar.
4. Testes dos sócios: em **/admin/ > Contas de teste**, ative o e-mail de cada um. Conta de teste envia vídeos sem gastar créditos e o pedido chega marcado como TESTE (no painel e no e-mail). Dá para remover a qualquer momento. Também dá para fixar e-mails na variável `TESTADORES` (separados por vírgula). Para cortesias de verdade, use **Dar créditos**.

## Pendências
- Domínio, Resend e `LOGIN_CODIGO_NO_PAINEL="0"`.
- `VENDEDOR_DOC` (CPF/CNPJ) no recibo e nos rodapés.
- Pixel do Meta em `public/assets/config.js`.
- Automação da edição com a API do Claude (fase 2).

## Opções A e B da página de vendas

- Links para anúncios: `https://profissionaledit.com/a/` e `https://profissionaledit.com/b/`. A página inicial mostra a opção escolhida em `public/_redirects` (troque `/a/` por `/b/` na linha `/  /a/  200`).
- Em **/admin/ > Vendas**, a coluna Página mostra de qual opção (e de qual vídeo do anúncio) veio cada venda. O `src` (a ou b), o `v` (vídeo do anúncio) e as UTMs seguem até a compra.
- As duas usam a mesma identidade. A A tem vídeos reais no fundo, antes e depois e a escolha de formatos com preço; a B é centralizada, com faixa no topo, vídeo de demonstração e texto mais curto.
- Rolagem: na A é normal. Na B, no computador, cada seção ocupa a tela e uma rolada (ou seta, Page Down, espaço) leva à próxima, com bolinhas de navegação à direita. Seções marcadas com `data-tela="Nome"`. No celular a rolagem é livre, com encaixe suave no começo de cada seção.
