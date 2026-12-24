<div align="center">

# ⚔️ Frente de Ferro

### Estratégia em tempo real para o celular. Partidas curtas, guerra de verdade.

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Capacitor](https://img.shields.io/badge/Capacitor-119EFF?style=for-the-badge&logo=capacitor&logoColor=white)
![Android](https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=white)
![iOS](https://img.shields.io/badge/iOS-000000?style=for-the-badge&logo=apple&logoColor=white)

</div>

![Frente de Ferro](store/graficos/banner-1024x500.png)

**[Site do jogo](https://bbrunno18.github.io/frente-de-ferro/)** · **[Jogar agora no navegador](https://bbrunno18.github.io/frente-de-ferro/jogar/)**

## O jogo

Estratégia em tempo real ambientada em 1945, feita para o toque. Você ergue a base, toma poços de petróleo, treina tropas e destrói o inimigo em partidas de 10 a 20 minutos. É grátis e sem anúncios. A Edição Completa, vendida no site por Pix, abre mais dois exércitos, dez missões, três mapas, tropas e construções novas, salas online e partidas salvas.

| | Grátis | Completa |
|---|:-:|:-:|
| Exércitos | 4 | 6 |
| Missões | 20 | 30 |
| Mapas | 8 | 11 |
| Tropas, veículos e aviões | 19 | 25 |
| Construções e defesas | 17 | 21 |
| Entrar na sala de um amigo | sim | sim |
| Criar salas e salvar a partida | não | sim |

- **Quatro níveis:** Soldado, Sargento, Capitão e General.
- **Online** com até 4 jogadores, por convite.
- **Perfil do jogador** e ranking (o ranking aparece quando há servidor configurado, veja abaixo).
- **Teste do aparelho e da conexão** nas configurações.

![Batalha](store/graficos/tela-3-batalha.png)

## Site e Edição Completa

- `site/` é a página de apresentação e venda. Preço, chave Pix e contato ficam em `site/config.ts`.
- `npm run build:site` monta tudo em `dist-site/`: o site na raiz e o jogo em `/jogar`. É isso que o GitHub Actions publica.
- `src/premium/catalogo.ts` lista o que é pago, `src/campaign/premium.ts` traz as missões e `src/premium/License.ts` confere o código de ativação.
- O código é assinado (ECDSA P-256) e conferido no aparelho, sem servidor. **A chave que assina não está aqui e não pode ser colocada neste repositório.**
- Nos apps das lojas o jogo não mostra preço nem pagamento: só dá para ativar um código já comprado.

## Ranking

O servidor é um banco Postgres com funções próprias (`supabase/migrations/0001_ranking.sql`), que calculam os pontos. Rode essa migração em um projeto Supabase e defina `VITE_RANK_URL` e `VITE_RANK_KEY` (chave pública) no build. Sem isso, o perfil funciona só no aparelho.

## 🧱 Tecnologia

TypeScript, Vite, Three.js, PeerJS (partidas online), Capacitor 7 (Android e iOS).

## 🚀 Como rodar

```bash
npm install
npm run dev            # abra o endereço "Network" no celular (mesmo Wi-Fi)
```

Outros comandos úteis:

```bash
npm run build:mobile   # compila e sincroniza com Android e iOS
npm run open:android   # abre no Android Studio
npm run open:ios       # abre no Xcode (precisa de macOS)
npm run sim -- normal 12   # simula IA contra IA e mostra economia e exército
npm run test:missions
npx tsx tools/save-test.ts   # guarda e retoma partidas
npm run build:site         # site + jogo em dist-site/
npm run test:balance
```

## 🕹️ Controles

| Ação | Celular | Computador |
|---|---|---|
| Selecionar e ordenar | Toque | Clique e botão direito |
| Caixa de seleção | Botão **▭ Caixa** e arrastar | Arrastar |
| Selecionar todo o exército | Botão **⚔ Exército** | Botão **⚔ Exército** |
| Mover a câmera | Arrastar, 2 dedos ou minimapa | Setas, WASD ou borda da tela |
| Zoom | Pinça | Roda do mouse |

## 📚 Documentação do projeto

- [`docs/GDD.md`](docs/GDD.md): design do jogo (facções, mecânicas, economia)
- [`docs/HISTORIA.md`](docs/HISTORIA.md): a origem da guerra
- [`docs/APP.md`](docs/APP.md): como gerar os apps para iPhone, iPad e Android
- [`docs/DESENVOLVIMENTO.md`](docs/DESENVOLVIMENTO.md): guia técnico de desenvolvimento

---

## 🤝 Quer um sistema assim para o seu negócio?

Este projeto faz parte do portfólio da **BR Intelligence**: sistemas sob medida, agentes de IA que atendem no WhatsApp e sites feitos para vender. O foco são empresas e clínicas que querem atender melhor, perder menos clientes e ganhar tempo.

- 💬 **Fale agora com o nosso agente de IA no WhatsApp:** [wa.me/556193541717](https://wa.me/556193541717?text=Ol%C3%A1!%20Vim%20pelo%20seu%20GitHub%20e%20quero%20saber%20mais%20sobre%20os%20seus%20sistemas.)
- ✉️ **E-mail:** [bbrunno18@yahoo.com.br](mailto:bbrunno18@yahoo.com.br)
- 🌐 **Site:** https://br-intelligence.vercel.app
- 💼 **Mais projetos:** https://github.com/bbrunno18
- 📍 **Brasília/DF**, com atendimento para todo o Brasil

> Tem uma ideia, um processo manual que cansa ou um atendimento que perde cliente? Chame o agente no WhatsApp e vamos transformar isso em sistema.

<sub>Criado por **Brunno Almeida** · BR Intelligence</sub>
