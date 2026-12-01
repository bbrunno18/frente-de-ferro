# Frente de Ferro — melhorias entregues

## RTS jogável a partir do código fornecido

- Preservar o ciclo principal de estratégia em tempo real: construção, economia de cristal de cobalto, produção, seleção, ordens, combate e vitória/derrota.
- Integrar no projeto Three.js/Vite gerenciado o código completo enviado no arquivo TXT, mantendo IA, facções, campanha, minimapa, salvamento e suporte a layout paisagem.

## Apresentação e legibilidade tática

- Manter os modelos procedurais militares sci-fi como fallback confiável quando os GLBs históricos não estiverem disponíveis.
- Reforçar a identidade visual de Frente de Ferro com HUD escuro, acentos dourados/ciano, cartões de facção e leitura clara de recursos e produção.
- Preservar feedbacks de seleção, dano, disparos, explosões, objetivos e estado de combate já previstos no código.

## Integração e robustez

- Isolar os módulos do starter que não pertencem ao RTS para evitar dependências de Rapier no typecheck.
- Validar o build Vite, o carregamento do jogo e os scripts de simulação/teste do projeto.
- Preparar a versão para checkpoint Web depois das verificações.
