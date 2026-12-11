# Black Web

Recriação web jogável do projeto **Black**, feita em Three.js, TypeScript, WebGL e Rapier. Esta primeira etapa é single-player, com foco em carregamento rápido, baixo uso de memória e futura evolução para multiplayer.

## Executar localmente

```bash
pnpm install
pnpm dev       # servidor de desenvolvimento
pnpm build     # build de produção e verificação de tamanho
pnpm test      # testes unitários
pnpm smoke     # smoke test desktop e mobile com Chromium
```

## Controles

- **WASD:** movimentação
- **Mouse:** olhar ao redor; clique captura o cursor
- **Clique esquerdo:** atirar
- **R:** recarregar
- **F:** avanço rápido
- **Esc:** pausar
- **Touch:** joystick flutuante no lado esquerdo, arraste no lado direito, botões de avançar e atirar

## Estrutura principal

| Caminho | Responsabilidade |
| --- | --- |
| `src/game/game.ts` | Loop FPS, tiro, munição, inimigos, dano, objetivo e resultados |
| `src/game/world.ts` | Corredor tático procedural, coberturas, luzes e spawns |
| `src/game/player.ts` | Movimentação FPS, colisões e física Rapier |
| `src/game/camera.ts` | Câmera em primeira pessoa e FOV responsivo |
| `src/engine/input.ts` | Teclado, mouse, gamepad e touch |
| `src/ui/ui.ts` | Menu, HUD, pausa, configurações e resultados |
| `src/styles/main.css` | Identidade visual responsiva do Black Web |
| `assets/models/` | Modelos 3D originais registrados no manifesto |
| `game-sharing.json` | Metadados de compartilhamento e favicon |

O jogo não distribui a ISO original. O cenário e os elementos provisórios da versão web são conteúdo original/procedural, preparado para futuras alterações.

## Validação

O projeto foi validado com build de produção, 52 testes unitários e smoke test no Chromium real cobrindo boot, HUD, movimentação, tiro, recarga, pausa, configurações, conclusão da missão e touch portrait.

## Créditos e licenças

O projeto usa Three.js (MIT), Rapier (Apache-2.0) e fontes ManusCC0 distribuídas sob CC0 1.0. Consulte `public/fonts/ManusCC0-LICENSE.txt`.
