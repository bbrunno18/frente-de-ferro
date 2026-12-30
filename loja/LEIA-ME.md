# Venda automática do Frente de Ferro

O cliente escreve nome e e-mail, aceita os termos, passa pelo validador da Cloudflare, confirma o e-mail com um código de 6 números e paga o Pix. Quando o Pix cai, a tela libera o jogo sozinha e o link vai para o e-mail dele.

Enquanto faltar algum ajuste abaixo, o site continua com a venda conferida à mão. Nada quebra no meio do caminho.

**As chaves são só suas.** Cole cada uma direto no painel da Cloudflare. Nunca mande chave por conversa, e-mail ou GitHub: este repositório é público.

## 1. Colocar o site na Cloudflare

1. Crie a conta grátis em https://dash.cloudflare.com/sign-up.
2. Em **Workers & Pages**, toque em **Create application**, escolha **GitHub** e autorize o repositório `frente-de-ferro`.
3. Confira os campos: comando de build `npm run build:site`, comando de deploy `npx wrangler deploy`. O de build é obrigatório: sem ele o site não é montado e o envio falha. Toque em **Save and Deploy**.
4. No fim aparece o seu endereço, parecido com `https://frente-de-ferro.SEU-NOME.workers.dev`. Abra: o site e o jogo já devem funcionar.

O banco de dados é criado sozinho nesse primeiro envio. Daí em diante, todo envio para o GitHub atualiza o site.

**Se o envio falhar com erro de autenticação no D1:** a chave que a Cloudflare cria para os envios pode vir sem permissão para o banco. Abra **My Profile → API Tokens**, edite a chave usada pelo projeto, acrescente **Account → D1 → Edit**, salve e repita o envio.

Os ajustes dos próximos passos vão em **Settings → Variables and Secrets** do projeto. Use o tipo **Secret** para chaves e **Text** para o resto.

## 2. Chave que assina os códigos do jogo

| Nome | Tipo | Valor |
|---|---|---|
| `LICENCA_CHAVE` | Secret | o conteúdo do arquivo `licenca-chave.txt`, que você recebeu à parte |

Quem tem essa chave cria códigos de graça. Guarde uma cópia em lugar seguro.

## 3. Validador (Turnstile)

Na Cloudflare, abra **Turnstile**, crie um widget no modo **Managed** e ponha o seu endereço, sem `https://`, na lista de hostnames.

| Nome | Tipo | Valor |
|---|---|---|
| `TURNSTILE_SITE` | Text | Site Key |
| `TURNSTILE_SECRETA` | Secret | Secret Key |

## 4. Pix (Mercado Pago)

1. Na sua conta do Mercado Pago, cadastre uma chave Pix. Sem ela o Pix não é gerado.
2. Entre em https://www.mercadopago.com.br/developers/panel/app e crie uma aplicação para pagamentos online, com Checkout Transparente e API de Orders.
3. Ative as **credenciais de produção** e copie o **Access Token**.
4. Em **Webhooks**, no modo **Produção**, ponha `https://SEU-ENDERECO/api/aviso`, marque o evento **Order (Mercado Pago)** e salve. Depois revele e copie a **assinatura secreta**.

| Nome | Tipo | Valor |
|---|---|---|
| `MP_TOKEN` | Secret | Access Token de produção |
| `MP_ASSINATURA` | Secret | assinatura secreta do Webhook |

## 5. E-mail

Escolha um dos dois:

- **Com domínio próprio (recomendado): Resend.** Cadastre o domínio em https://resend.com/domains, crie os registros que ele mostrar e gere uma chave. A chance de cair no spam é menor.
- **Sem domínio: Brevo.** Crie a conta em https://www.brevo.com, confirme o seu e-mail como remetente e gere uma chave de API.

| Nome | Tipo | Valor |
|---|---|---|
| `RESEND_CHAVE` ou `BREVO_CHAVE` | Secret | a chave do serviço escolhido |
| `EMAIL_REMETENTE` | Text | `Frente de Ferro <jogo@seudominio.com.br>`, ou o e-mail confirmado no Brevo |
| `EMAIL_DONO` | Text | onde você recebe os avisos de venda e as respostas dos clientes |

## 6. Seus dados e o preço

| Nome | Tipo | Valor |
|---|---|---|
| `VENDEDOR_NOME` | Text | seu nome completo ou razão social |
| `VENDEDOR_DOCUMENTO` | Text | CPF ou CNPJ |
| `VENDEDOR_ENDERECO` | Text | endereço para contato |
| `PRECO_CENTAVOS` | Text | `990` é R$ 9,90. Vazio também vale 990. O mínimo é 100 |

O Decreto 7.962/2013 pede nome, CPF ou CNPJ e endereço do vendedor no site. Eles aparecem no rodapé, na compra e nos e-mails.

## 7. Conferir e testar com dinheiro de verdade

1. Abra `https://SEU-ENDERECO/api/loja`. Se `aberta` for `true`, a venda está ligada. Se não, `faltam` diz o que falta.
2. Mude `PRECO_CENTAVOS` para `100` e compre o jogo você mesmo por R$ 1. Use um e-mail diferente do da sua conta do Mercado Pago e pague por outro banco: ele pode recusar quando quem compra e quem vende são a mesma pessoa.
3. Confira: a tela mudou sozinha, o e-mail chegou, o botão ativou a Edição Completa e você recebeu o aviso da venda.
4. No e-mail, toque em **Ver o pedido ou pedir a devolução** e desista da compra. Devolva o R$ 1 no Mercado Pago. O aviso de devolução deve chegar.
5. Volte `PRECO_CENTAVOS` para `990`.

## 8. Endereço próprio (opcional)

Registre o domínio em https://registro.br, adicione-o à Cloudflare no plano grátis e troque os servidores DNS no Registro.br pelos que ela indicar. Depois, no projeto, abra **Settings → Domains & Routes** e adicione o domínio. Atualize também a lista do Turnstile e o endereço do Webhook no Mercado Pago.

## No dia a dia

- **Venda:** nada a fazer. Você recebe um e-mail por venda.
- **Devolução:** chega um e-mail com o número da cobrança. Abra-a no Mercado Pago e devolva o valor. O cliente é avisado e o código para de valer sozinho.
- **Cliente perdeu o link:** ele mesmo pede de novo no site, em **Já comprei e perdi o link**.
- **Pix com valor diferente ou pago duas vezes:** você recebe um e-mail explicando. O jogo só é liberado com o valor certo.
- **Desligar um código vazado:** em **Storage & Databases → D1**, no console do banco, rode `UPDATE pedidos SET status = 'devolvido' WHERE id = 'FF...'`.
- **Algo não funcionou:** os erros ficam em **Observability** (ou **Logs**) do projeto.

## Como funciona por dentro

| Arquivo | Papel |
|---|---|
| `index.ts` | rotas, validador, tarefa de 10 em 10 minutos |
| `pedidos.ts` | regras da venda. `acerta` é o único ponto que libera o jogo |
| `pix.ts` | conversa com o Mercado Pago. Para trocar de serviço, crie outro objeto `Cobrador` |
| `correio.ts` | os e-mails e o envio por Resend ou Brevo |
| `codigo.ts` | assina os códigos do jogo |
| `banco.ts` | tabelas e limpeza |

O aviso do Mercado Pago nunca libera nada por si só: o servidor confere a assinatura, pergunta ao Mercado Pago se o Pix caiu e compara o valor. Se o aviso se perder, a tela do cliente e a tarefa de 10 em 10 minutos descobrem o pagamento.

Pedidos não pagos são apagados em 30 dias. Para testar no computador: `npx wrangler dev --env-file CAMINHO`, com um arquivo de ajustes fora desta pasta.
