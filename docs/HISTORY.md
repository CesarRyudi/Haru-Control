# 📜 Histórico Técnico de Desenvolvimento - Haru Control

> **AI Instruction (Token Diet):** Este arquivo contém estritamente o histórico de desenvolvimento da **FASE ATUAL** (ativa). 
> Quando uma fase for concluída, todo o conteúdo correspondente deve ser movido para `docs/HISTORY_ARCHIVE.md`, mantendo este arquivo enxuto para poupar tokens de contexto.

---

## 📍 Fase 2: Expansão Operacional, Automações & Relatórios

### [2026-09-09] Refinamento de Backlog e Catalogação de Novas Features

- **Contexto:** Mapeamento estruturado de melhorias operacionais, de inteligência de dados e de usabilidade para o ciclo imediato e futuro do Haru Control.
- **Funcionalidades Mapeadas & Planejadas:**
  - **Navegação Mobile:** Alternância rápida entre abas do Quadro de Pedidos por gesto de deslizar horizontal (swipe) na zona inferior da tela.
  - **Comanda WhatsApp:** Simplificação do texto copiado para o formato enxuto original (remoção do nome do cliente e opcional de endereço).
  - **Integração Pix:** Geração dinâmica de código Copia e Cola / QR Code com valor exato e gestão de status (Mercado Pago / Ton).
  - **Histórico & Pedidos Retroativos:** Endpoint `POST /orders/batch` para importação/carga em lote com datas customizadas, nova tela de histórico geral e edição total de pedidos.
  - **Confirmação Interna & Controle de Alarme:** Checkbox com default marcado para envio opcional de notificação emergencial Pushover e confirmação de ciência (ACK) direto na UI do app.
  - **Insights & Projeção:** Cálculo de projeção mensal linear de faturamento (*run-rate*) nos Insights.
  - **Inteligência Preditiva:** Previsão estatística de demanda por dia da semana e sugestão automática de fornada/produção diária cruzada com estoque.
  - **Gestão de Perdas:** Módulo contábil de descarte de produtos/insumos por validade ou quebra vinculado ao Ledger (`WASTE`) e análises nos Insights.
### [2026-09-09] Implementação das Melhorias 1, 2 e 5 (Swipe, Comanda WhatsApp e ACK/Notificação)

- **Contexto:** Execução das três primeiras melhorias prioritárias para otimização da experiência diária do atendimento e gestão de pedidos.
- **Implementações Realizadas:**
  - **1. Navegação por Swipe nas Abas (`OrderBoard.tsx`):**
    - Adicionado suporte a gestos de deslizar (touch swipe left/right) na tela com tolerância mínima de 50px e proporção `deltaX > 1.5 * deltaY`, permitindo trocar de abas (`Rascunho` ↔ `Produção` ↔ `Entrega` ↔ `Concluídos`) com o dedão na parte inferior sem travar a rolagem vertical.
    - Ignorados toques iniciados em botões, campos de texto ou modais para evitar conflitos de interação.
  - **2. Simplificação da Comanda Copiada para WhatsApp (`OrderBoard.tsx`):**
    - Removido o campo `Cliente: ${nome}` da comanda gerada no botão 📋 de cópia rápida.
    - Mantido apenas o endereço de entrega (caso preenchido), preservando o formato enxuto e direto ao ponto.
  - **3. Confirmação no App (ACK) e Checkbox de Notificação (`OrderForm.tsx`, `OrderBoard.tsx`, API e Prisma):**
    - `schema.prisma`: Adicionado campo `notify Boolean @default(true) @map("notify")` no modelo `Order`, aplicado via migration `20260909132237_add_order_notify_field`.
    - `OrderForm.tsx`: Adicionado checkbox com valor padrão marcado (`true`) permitindo desativar o alerta sonoro no celular para pedidos presenciais de balcão.
    - `OrderBoard.tsx`: Liberado o botão de confirmação (`⏱️ Confirmar`) e badge (`✅ Confirmado`) no card e no modal de detalhes mesmo para pedidos sem `pushoverReceipt`.
    - `orders.service.ts`: API verifica o campo `notify` antes de invocar o `pushoverService.sendOrderAlert`.
- **Validação:** Compilação dos pacotes `types`, `api` e `mobile` concluída com 100% de sucesso.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-10] Implementação de Pedidos Retroativos, Tela de Histórico Geral e Edição Flexível

- **Contexto:** Necessidade de registrar pedidos passados/históricos diretamente pelo app ou em lote (batch), consultar todo o histórico com filtros avançados e permitir editar metadados e itens de pedidos já concluídos ou cancelados.
- **Implementações Realizadas:**
  - **1. Banco de Dados & Prisma (`schema.prisma`):**
    - Adicionado campo `completedAt DateTime? @map("completed_at")` no modelo `Order`.
    - Gerada e aplicada com sucesso a migration `20260910025657_add_order_completed_at` no banco de dados.
    - Sincronizados tipos compartilhados em `libs/types/src/lib/types.ts`.
  - **2. API NestJS (`orders.controller.ts` & `orders.service.ts`):**
    - **Endpoint Batch:** Implementado `@Post("batch")` para criação em lote de pedidos com suporte a datas (`createdAt`, `completedAt`), status customizado, cliente, endereço e itens com preços unitários específicos.
    - **Filtros no `findAll`:** Adicionados filtros opcionais por `startDate`, `endDate`, `customerId` e busca textual `search` (case-insensitive em ID, cliente, endereço e produtos).
    - **Edição Flexível (`update`):** Removida a trava rígida que impedia edição de pedidos já concluídos/cancelados. Agora é possível retificar datas (`createdAt`, `completedAt`), cliente, endereço, taxa de entrega, status e itens, sincronizando automaticamente os lançamentos contábeis de estoque (Ledger) e o registro de faturamento em `Sale`.
    - **Conclusão (`complete`):** Atualização automática de `completedAt` e upsert atômico na tabela `Sale`.
  - **3. Frontend Mobile (`OrderHistory.tsx`, `OrderHistory.css` & `OrderBoard.tsx`):**
    - **Nova Tela `/orders/history`:** Criada página dedicada com cabeçalho, KPIs de faturamento e volume de pedidos concluídos, e cards detalhados com badges coloridos de status.
    - **Filtros Avançados:** Barra de filtros com busca textual em tempo real, seletor de status (`TODOS`, `COMPLETED`, `CANCELLED`, `PENDING`, `READY`, `DRAFT`), intervalo de datas (`startDate` a `endDate`) e botão de limpeza.
    - **Modal "Novo Pedido Histórico":** Formulário completo para inclusão retroativa de pedidos passados, permitindo definir data/hora de criação e conclusão, cliente, endereço, taxa de entrega, seleção de múltiplos produtos com quantidade e preço unitário customizável, cálculo de total dinâmico e controle de notificação Pushover (desmarcado por padrão para histórico).
    - **Modal "Editar Pedido":** Modal direto no card para edição flexível de qualquer pedido listado no histórico.
    - **Navegação:** Adicionado botão de atalho `📜 Histórico` no cabeçalho do `OrderBoard` e rota `/orders/history` registrada em `App.tsx` com o `AppLayout`.
- **Validação:** Compilação de todos os projetos (`types`, `api`, `mobile`) concluída com 100% de sucesso.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-10] Implantação da Infraestrutura de Testes Automatizados E2E com Playwright

- **Contexto:** Necessidade de instituir uma suíte de testes de ponta a ponta (E2E) robusta, confiável e automatizada para prevenir regressões e comprovar o funcionamento de novas features na aplicação mobile-first Haru Control.
- **Implementações Realizadas:**
  - **1. Arquitetura & Configuração Playwright (`playwright.config.ts`, `e2e/tsconfig.json`):**
    - Configurado ambiente Playwright com suporte nativo a TypeScript, emulação mobile-first (`Pixel 7`, viewport 412x915, `hasTouch: true`).
    - Integração de `webServer` no config para subida e checagem automática dos serviços de backend (`:3000/products`) e frontend mobile (`:4200`).
    - Adicionados scripts no `package.json`: `test:e2e`, `test:e2e:ui`, `test:e2e:headed` e `test:e2e:codegen`.
    - Configurado `.gitignore` para pastas de relatórios, traces e `.auth`.
  - **2. Sessão Rápida & Fixtures (`auth.setup.ts`, `base-test.ts`):**
    - Implementado setup global que executa login por PIN uma única vez e persiste o estado em `e2e/.auth/user.json`, reaproveitando o login instantaneamente nos demais testes.
    - Criada fixture customizada `test` que injeta automaticamente todos os Page Objects prontos para uso.
  - **3. Page Object Model (POM) (`e2e/page-objects/`):**
    - `LoginPage.ts`: Ações e seletores da tela de PIN e descarte de biometria.
    - `OrderBoardPage.ts`: Ações das abas, cards, avanço de status no Kanban, modal e gestos de swipe.
    - `OrderFormPage.ts`: Ações de seleção de cliente, adição de produtos, taxa de entrega e submissão.
    - `OrderHistoryPage.ts`: Ações da tela de histórico, filtros de busca, modal de pedido retroativo e cards.
  - **4. Suíte de Testes Críticos (`e2e/specs/`):**
    - `01-auth.spec.ts`: Validação de login com PIN incorreto (exibe erro) e PIN correto (carrega Kanban).
    - `02-order-lifecycle.spec.ts`: Fluxo completo do pedido (criar novo no formulário -> validar no Kanban -> avançar para Produção com confirmação ACK -> avançar para Entrega -> concluir).
    - `03-mobile-gestures.spec.ts`: Navegação direta entre abas e teste de gestos de swipe horizontal por toque em tela sensível.
    - `04-history-retroactive.spec.ts`: Acesso ao Histórico, cadastro de pedido retroativo e filtros de busca.
  - **5. Correção de Bug Descoberto nos Testes (`orders.service.ts`):**
    - Identificado e corrigido bug de timezone (offset UTC-3) no filtro por data da API (`date`, `startDate`, `endDate`), garantindo que buscas por pedidos do dia atual considerem o fuso horário local e o campo `completedAt`.
  - **6. Documentação para QA (`e2e/README.md`):**
    - Criado guia completo de onboarding para o novo QA com tabela de equivalência Python (`pytest-playwright`) vs TypeScript (`@playwright/test`), comandos úteis e tutorial de novos testes.
- **Validação:** 7 testes E2E executados e aprovados com 100% de sucesso (21.6s). Workspace completo (`types`, `utils`, `api`, `mobile`) compilado com sucesso.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-11] Resolução do BUG-002: Unificação da Criação e Edição de Pedidos Históricos no OrderForm

- **Contexto:** Relatado pelo usuário que o modal de pedidos históricos na tela de histórico (`/orders/history`) apresentava quebra de layout com overflow horizontal de itens em telas menores/mobile. Questionada e acordada a oportunidade de reaproveitar a tela canônica `OrderForm` (`/orders/new` e `/orders/:id/edit`), já amplamente testada, validada e familiar para o operador, eliminando duplicação de lógica e componentes.
- **Implementações Realizadas:**
  - **1. Eliminação dos Modais Duplicados em `OrderHistory.tsx` & `OrderHistory.css`:**
    - Removidos completamente os modais inline de criação retroativa e edição de pedidos, estados redundantes (`products`, `customers`, `draftItems`) e classes de CSS associadas (~700 linhas de código removidas).
    - O botão "＋ Pedido Histórico" agora navega diretamente para `/orders/new?retroactive=true`.
    - O botão "✏️ Editar Pedido" nos cards agora navega diretamente para `/orders/${order.id}/edit`.
  - **2. Extensão e Suporte a Pedidos Retroativos e Edição em `OrderForm.tsx`:**
    - Detecta `isRetroactive` via query string `?retroactive=true` e `isEdit` via parâmetro de rota.
    - Seção visual dedicada e responsiva "📅 Data & Status do Pedido", preenchida por padrão para pedidos retroativos (status `COMPLETED`, notificação Pushover desmarcada por padrão) e disponível para edição.
    - Suporte a retificação de datas de criação (`createdAt`) e conclusão (`completedAt`), sincronizadas com o backend no formato ISO 8601.
    - Redirecionamento inteligente: ao salvar ou continuar com avisos em pedidos históricos, retorna diretamente para `/orders/history`.
  - **3. Atualização dos Testes Automatizados E2E (`OrderHistoryPage.ts` & `04-history-retroactive.spec.ts`):**
    - Atualizado o Page Object `OrderHistoryPage` para interagir com o fluxo da tela cheia `OrderForm`.
    - Execução da suíte completa de testes E2E do Playwright (`npx playwright test`): 7/7 testes aprovados com sucesso.
- **Validação:** Workspace compilado com sucesso (`npx nx run-many -t build`) e suíte Playwright verde (7 passed).
### [2026-09-11] Bloqueio Rigoroso de Alertas de Emergência para Pedidos Históricos

- **Contexto:** Solicitação explícita para garantir que pedidos históricos/retroativos NUNCA gerem alertas ou notificações sonoras de emergência (Pushover) no celular sob nenhuma hipótese.
- **Implementações Realizadas:**
  - **1. Backend (`orders.service.ts`):**
    - `create()`: Determina se o pedido é histórico (status `COMPLETED` ou data `createdAt` no passado). Caso seja, força `notify = false`, impedindo qualquer registro de alerta.
    - `createBatch()`: Força `notify: false` explicitamente para todos os pedidos importados em lote.
    - `update()`: Impede disparos de `sendOrderAlert()` se o pedido já estava concluído, se está sendo concluído ou se sua data de criação é anterior ao momento atual (passado). Força `updateData.notify = false`.
  - **2. Frontend Mobile (`OrderForm.tsx`):**
    - Adicionado memo `isHistorical` verificando `isRetroactive`, status `COMPLETED` ou data no passado.
    - Ocultado o checkbox de notificação Pushover quando em contexto histórico, substituindo-o por um indicativo visual informativo (`🔕 Alertas desativados: Pedidos históricos nunca geram notificações de emergência no celular`).
    - No payload de submissão e no `loadOrder()`, `notify` é estritamente garantido como `false`.
- **Validação:** Workspace compilado com sucesso (`npx nx run-many -t build`) e todos os 7 testes E2E do Playwright validados com sucesso.
- **Documentação Atualizada:** [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-11] Promoção de Pedidos para a Barra de Navegação Inferior & Filtros Rápidos de Data

- **Contexto:** Solicitação do usuário para transformar a tela de Pedidos em uma entidade de primeira classe (como Clientes, Produtos, etc.), integrando-a diretamente à barra de navegação inferior (`BottomNavigation`) e adicionando atalhos rápidos de filtro de período (Hoje, Ontem, Últimos 7 dias, Este Mês, Mês Passado, Todos).
- **Implementações Realizadas:**
  - **1. Barra Inferior (`BottomNavigation.tsx`):**
    - Adicionado o item `{ path: "/orders/history", icon: "🧾", label: "Pedidos" }` logo após "Início".
    - Ajustada a detecção de item ativo para rotas com prefixo (`startsWith`), garantindo que o botão fique destacado ao navegar pelo histórico.
  - **2. Filtros Rápidos de Data (`OrderHistory.tsx` & `OrderHistory.css`):**
    - Adicionada barra com chips de filtro rápido: `Hoje`, `Ontem`, `Últimos 7 dias`, `Este Mês`, `Mês Passado`, `Todos`.
    - Ao tocar em um chip, os campos `startDate` e `endDate` são preenchidos e a listagem é filtrada instantaneamente.
    - Estilização responsiva em linha com scroll horizontal suave (`.quick-filters-scroll`) sem quebra em telas compactas.
    - O cabeçalho foi padronizado com as demais páginas de entidades (`🧾 Histórico de Pedidos` sem botão redundante de voltar, uma vez que a barra inferior está sempre presente).
  - **3. Backend (`orders.service.ts`):**
    - Ajustado o filtro de data para pedidos com status `COMPLETED` com `startDate` e `endDate`, filtrando por `completedAt` (ou `createdAt` caso `completedAt` seja nulo) para máxima precisão nos relatórios contábeis.
  - **4. Testes Automatizados E2E (`04-history-retroactive.spec.ts`):**
    - Adicionado teste específico validando acesso a Pedidos via clique no ícone da barra de navegação inferior e alternância entre chips de filtros rápidos de data.
- **Validação:** Workspace compilado com sucesso (`npx nx run-many -t build`) e 8/8 testes E2E do Playwright aprovados com sucesso (23.0s).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-17] Implementação da Projeção de Faturamento e Módulo de Descarte de Estoque

- **Contexto:** Necessidade operacional de prever o faturamento mensal (run-rate) para planejamento financeiro e compras, além de registrar formalmente perdas de produtos e insumos (quebras, falhas de forno, validade vencida, degustações) no Ledger Contábil (ADR-01) sem corrupção ou apagamento de dados.
- **Implementações Realizadas:**
  - **1. Banco de Dados & Prisma (`schema.prisma`):**
    - Adicionado enum `WasteReason` (`EXPIRED`, `DAMAGE`, `BAKING_FAILURE`, `TASTING`, `OTHER`).
    - Adicionada operação `WASTE` ao enum `LedgerOperationType`.
    - Estendido `LedgerEntry` com os campos `wasteReason WasteReason? @map("waste_reason")` e `notes String? @map("notes")`.
    - Criada e aplicada com sucesso a migration `20260917193214_add_stock_waste_fields`.
  - **2. Tipos Compartilhados (`libs/types`):**
    - Exportados `WasteReason`, `WASTE_REASON_LABELS`, `WASTE_REASON_ICONS`, `StockWasteDto`, `MonthlyProjection` e `WasteMetrics`.
  - **3. Backend NestJS (`apps/api`):**
    - `StockService`:
      - `recordWaste(productId, quantity, reason, notes)`: validação estrita e lançamento negativo imutável no Ledger (`LedgerOperationType.WASTE`).
      - `calculateProductCost(product)`: computa custo real a partir da Ficha Técnica (BOM) ou preço cadastrado.
      - `getWasteHistory(startDate, endDate)` e `getWasteMetrics(startDate, endDate)`: agregação de volume e custo financeiro estimado de perdas, distribuição percentual por motivo e ranking de produtos com maior desperdício.
    - `StockController`: endpoints `@Post("waste")`, `@Get("waste/history")` e `@Get("waste/metrics")`.
    - `OrdersService.getMetrics`: adicionados cálculo da **Projeção Mensal linear (Run-Rate)** e consolidação das métricas de descarte no payload de `/orders/metrics`.
  - **4. Frontend Mobile (`apps/mobile`):**
    - `Stock.tsx` & `Stock.css`:
      - Adicionada opção `🗑️ Registrar Descarte / Perda` no `FloatingActionButton`.
      - Modal intuitivo de descarte com seleção de produto, indicador de estoque atual, seletor de motivos em chips coloridos com ícones e campo de observação.
    - `Insights.tsx` & `Insights.css`:
      - **Card de Projeção Mensal:** exibido dinamicamente no mês atual com valor projetado em destaque, média diária realizada, dias decorridos/restantes e barra de progresso.
      - **Seção de Perdas & Descartes Operacionais:** KPIs de custo total e volume perdido, distribuição por motivo com barras percentuais e ranking dos produtos mais descartados.
  - **5. Testes E2E com Playwright:**
    - Criado spec `e2e/specs/05-waste-and-insights.spec.ts` cobrindo o fluxo de descarte via FAB e conferência da projeção e seção de perdas nos Insights.
- **Validação:** Monorepo compilado com 100% de sucesso (`nx run-many -t build` para `types`, `utils`, `api`, `mobile`).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-17] Resolução de BUG-003: Higienização do Cabeçalho e Reposicionamento da Aba de Histórico

- **Contexto:** Remoção de botão transitório de Histórico mantido no topo do quadro de pedidos e reorganização da ordem dos itens na barra de navegação inferior (`BottomNavigation`).
- **Implementações Realizadas:**
  - **1. Cabeçalho de Pedidos (`OrderBoard.tsx`):**
    - Removido o botão `<button className="history-btn-header">` ao lado do botão de Insights.
    - Mantidos no topo apenas os botões contextuais de `📊 Insights` e `📖 Ajuda`.
  - **2. Barra Inferior de Navegação (`BottomNavigation.tsx`):**
    - Reposicionada a aba de histórico para a última posição da barra inferior: `Início` (📋), `Clientes` (👥), `Produtos` (📦), `Produção` (🏭), `Estoque` (📊) e `Histórico` (📜).
    - Ajustado o rótulo de `"Pedidos"` para `"Histórico"` para distinguir claramente do quadro Kanban ativo na tela inicial.
  - **3. Suíte de Testes E2E (`OrderBoardPage.ts` e `04-history-retroactive.spec.ts`):**
    - Atualizado o método `goToHistory()` do Page Object para navegar pela barra inferior.
    - Atualizados os seletores dos testes Playwright correspondentes.
- **Validação:** Build do projeto `mobile` concluído com 100% de sucesso (`nx build mobile`).
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-17] Refinamento de UI/UX nos Insights: Dropdown de Período e Limpeza Visual

- **Contexto:** Substituição do seletor horizontal de chips por um seletor dropdown (`<select>`) responsivo e higienização visual do card de Projeção Mensal de Faturamento, removendo emojis gráficos excessivos.
- **Implementações Realizadas:**
  - **1. Seletor de Período (`Insights.tsx` e `Insights.css`):**
    - Substituídos os botões/chips com scroll horizontal por um elemento `<select className="insights-period-select">` completo com opções de período (`Mês Atual`, `Hoje`, `Últimos 7 dias`, `Últimos 30 dias`, `Mês Anterior` e `Personalizado (definir datas)`).
    - Estilização moderna com ícone de seta customizado via SVG, preenchimento confortável ao toque mobile e foco com anel lilás.
    - Preservada a área expansível de datas personalizadas (`Data Início`, `Data Fim` e botão `Aplicar`) quando a opção `Personalizado` é selecionada.
  - **2. Card de Projeção Mensal (`Insights.tsx` e `Insights.css`):**
    - Removido o emoji `🔮` e o wrapper `.projection-icon`.
    - O título e a badge de "Estimativa Run-Rate" agora alinham de maneira limpa e profissional com o valor em destaque.

### [2026-09-17] Resolução de BUG-004 e Unificação de Pedidos, Histórico e Descartes no OrderForm

- **Contexto:** Solicitação do usuário para unificar a operação de descarte de estoque no mesmo formulário de página inteira do `OrderForm`, permitindo alternar de modo ("Pedido Normal", "Pedido Histórico", "Descarte de Estoque") por um dropdown no topo esquerdo com pré-seleção por rota (`/orders/new`, `?mode=historical`, `?mode=waste`). Além disso, correção do bug de layout `BUG-004` onde as categorias de produtos limitavam a altura com rolagem interna ao conter mais de 6 produtos.
- **Implementações Realizadas:**
  - **1. Resolução do BUG-004 (`OrderForm.css`):**
    - Removidas as propriedades `max-height: 70vh;` e `overflow-y: auto;` de `.order-form .products-grid`.
    - As categorias agora expandem naturalmente no fluxo da página conforme a quantidade de produtos disponíveis.
  - **2. Backend: Endpoint de Descarte em Lote (`apps/api`):**
    - `StockController`: Adicionados DTOs `StockWasteBatchItemDto`, `StockWasteBatchDto` e o endpoint `@Post("waste/batch")`.
    - `StockService`: Implementado método `recordWasteBatch` executando transação atômica (`prisma.$transaction`), registrando todas as movimentações `LedgerOperationType.WASTE` no Ledger imutável.
  - **3. Frontend: Unificação e Modo Descarte no `OrderForm` (`OrderForm.tsx` & `OrderForm.css`):**
    - Seletor de Modo no Cabeçalho: Dropdown no topo esquerdo alternando entre "Pedido Normal", "Pedido Histórico" e "Descarte de Estoque", inicializado dinamicamente via parâmetros da URL (`?mode=historical`, `?mode=waste`, `?retroactive=true`).
    - Modal de Confirmação de Rascunho: Prevenção de perda acidental de dados ao trocar de modo com itens no carrinho.
    - Exibição Completa de Produtos: No modo descarte, a lista passa a exibir todos os produtos do inventário (insumos, bases, embalagens), e oculta os preços em R$, destacando as unidades de medida (`un`, `kg`).
    - Checkout Simplificado de Descarte: Ocultados cliente, endereço, notificação Pushover, taxa de entrega e totais financeiros. Inserido seletor de motivos (`WasteReason`) em chips interativos, campo de observações e resumo quantitativo de itens a descartar.
    - Submissão em Lote: Disparo atômico para `POST /stock/waste/batch` com feedback e redirecionamento de volta ao Estoque.
  - **4. Integração no Estoque (`Stock.tsx`):**
    - Atualizado o item `🗑️ Registrar Descarte / Perda` do `FloatingActionButton` para navegar diretamente para `/orders/new?mode=waste`.
    - Removidos modais, estados e lógica duplicada de descarte em `Stock.tsx`.
  - **5. Atualização da Suíte de Testes E2E (`05-waste-and-insights.spec.ts`):**
    - Adaptado o teste de ponta a ponta de descarte para seguir o novo fluxo unificado (FAB -> `/orders/new?mode=waste` -> seleção de produto e motivo -> submissão -> retorno a `/stock`).
- **Validação:** Compilação completa de `api` e `mobile` com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-18] Resolução de BUG-005 e Refinamentos de UX no OrderForm e Histórico

- **Contexto:** Solicitação do usuário para refinamentos de ergonomia e fluxo: alternância fluida entre Pedido Normal e Pedido Histórico sem limpar o carrinho nem exigir confirmação; remoção do atalho de configuração retroativa redundante; reposicionamento do dropdown de modo abaixo do título da página; resolução do bug `BUG-005` (chips de motivo do descarte sem feedback visual); migração do botão de "Novo Pedido Histórico" para botão flutuante (`FloatingActionButton`) e aplicação do mesmo padrão de seletor dropdown de período dos Insights na tela de Histórico de Pedidos.
- **Implementações Realizadas:**
  - **1. Resolução do BUG-005 (`OrderForm.tsx` & `OrderForm.css`):**
    - Unificada a nomenclatura das classes CSS (`.waste-reason-chip, .waste-chip-btn` e `.active`), restaurando o feedback visual imediato ao tocar em qualquer motivo de descarte.
  - **2. Transição Sem Perdas entre Normal e Histórico (`OrderForm.tsx`):**
    - `handleModeChange` agora detecta trocas diretas entre `normal` e `historical`, aplicando o novo modo sem acionar o modal de confirmação e preservando todos os itens adicionados no carrinho.
  - **3. Higienização e Reposicionamento do Cabeçalho (`OrderForm.tsx` & `OrderForm.css`):**
    - Removido o link `⚙️ Definir data retroativa ou status inicial` e o botão `✕ Ocultar`, visto que o modo do formulário já é controlado pelo seletor de topo.
    - O dropdown de tipo de registro agora se posiciona diretamente abaixo do título da tela (`<h1>Novo Pedido / Novo Pedido Histórico / Descarte`), melhorando a hierarquia visual.
  - **4. Botão Flutuante (FAB) no Histórico de Pedidos (`OrderHistory.tsx`):**
    - Removido o botão estático `btn-new-retroactive` do cabeçalho superior.
    - Adicionado o `FloatingActionButton` com ícone `＋` para criação de pedidos históricos na parte inferior direita da tela.
  - **5. Dropdown de Período Padronizado no Histórico (`OrderHistory.tsx` & `OrderHistory.css`):**
    - Substituídos os botões de chip com rolagem horizontal pelo seletor dropdown `<select className="history-period-select">` com opções: `Todos os Pedidos (Todo o Período)`, `Mês Atual`, `Hoje`, `Ontem`, `Últimos 7 dias`, `Mês Passado` e `Personalizado (definir datas)`.
    - Quando selecionado `Personalizado`, são exibidos inputs de data início e fim dedicados.
  - **6. Atualização de Page Objects e Testes E2E:**
    - `OrderHistoryPage.ts`: Atualizado seletor `newHistoricalOrderButton` para apontar para `.fab-button`.
    - `04-history-retroactive.spec.ts`: Adaptado para validar o novo dropdown `history-period-select`.
- **Validação:** Compilação dos pacotes com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-18] Suporte a Acesso Mobile em Rede Local (Wi-Fi)

- **Contexto:** Necessidade de rodar e testar o aplicativo diretamente no smartphone conectado na mesma rede Wi-Fi da máquina de desenvolvimento.
- **Implementações Realizadas:**
  - **1. Frontend Mobile (`apps/mobile/src/services/api.ts`):**
    - Atualizada a função de resolução da `baseURL` do Axios para detectar dinamicamente `window.location.hostname`.
    - Ao abrir a aplicação no celular via IP da máquina (ex: `http://192.168.15.7:4200`), as requisições para a API agora apontam automaticamente para `http://192.168.15.7:3000` em vez de falharem no `localhost` interno do celular.
  - **2. Subida dos Serviços em Segundo Plano:**
    - Servidores ativos e escutando em `0.0.0.0`: API NestJS na porta `3000` e Vite Mobile na porta `4200`.
    - Acesso disponível em `http://192.168.15.7:4200`.
- **Documentação Atualizada:** [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-19] Planejamento e Catalogação de Novas Demandas Operacionais

- **Contexto:** Alinhamento estratégico com o usuário para otimizações operacionais de alto impacto no fluxo da cozinha e atendimento:
- **Funcionalidades Mapeadas e Adicionadas ao Backlog Ativo ([docs/TASKS.md](docs/TASKS.md)):**
  - **1. Remoção da Página de Produção:** Simplificação do fluxo operacional eliminando `/manufacturing` e a aba na barra inferior, transferindo o registro de fabricação para a entrada de estoque de produto acabado.
  - **2. Barra Flutuante de Carrinho no `OrderForm`:** Indicador inferior flutuante com resumo de itens e total ao adicionar produtos ao carrinho, acelerando a visualização antes do checkout.
  - **3. Entrada de Estoque via Modal do Item (`Stock.tsx`):** Redirecionamento do modal de toque rápido no card de estoque para registrar primariamente entrada/produção de produtos no Ledger, deixando o ajuste manual apenas para conferências pontuais de inventário.
  - **4. Ocultação do Estágio "Em Entrega" e Renomeação para "Em Preparo":** Simplificação do fluxo visual do Kanban (avançando direto de Em Preparo para Concluído) mantendo compatibilidade do enum no backend.
  - **5. Movimentação de Pedidos em Lote no Kanban:** Suporte a seleção múltipla de cards (via checkbox/long-press), opção "Selecionar Todos" e barra flutuante de ações para transição em massa de status.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-19] Implementação das 5 Otimizações Operacionais (Remoção Produção, Drawer Carrinho, Entrada Estoque, Coluna Preparo e Ações em Lote)

- **Contexto:** Execução das demandas operacionais alinhadas com o usuário para dinamizar o atendimento e a gestão da cozinha no Haru Control: eliminação de telas desnecessárias, agilização na montagem de pedidos, facilidade na entrada de fornadas no estoque e movimentação em lote de comandas.
- **Implementações Realizadas:**
  - **1. Remoção da Página de Produção e Redirecionamento (`BottomNavigation.tsx`, `App.tsx`):**
    - Removida a aba `/manufacturing` da barra de navegação inferior, mantendo 5 abas equilibradas (`Início`, `Clientes`, `Produtos`, `Estoque`, `Histórico`).
    - Configurado redirecionamento transparente de `/manufacturing` para `/stock` no React Router.
  - **2. Barra Flutuante de Carrinho e Gaveta Deslizante no OrderForm (`OrderForm.tsx` & `OrderForm.css`):**
    - Barra inferior flutuante (`.floating-cart-bar`) exibindo total de itens e valor acumulado (ou unidades no modo descarte).
    - Gaveta inferior deslizante (Drawer Bottom Sheet) interativa com lista detalhada de itens, botões rápidos de incremento/decremento (`-`, `+`), remoção e avanço direto para o checkout.
    - Ocultação automática (fade out) via `IntersectionObserver` quando a seção de finalização/checkout entra no viewport.
  - **3. Entrada Rápida de Estoque por Toque no Card (`Stock.tsx` & `Stock.css`):**
    - Modal ao clicar no card de estoque agora abre primariamente no modo de Entrada (`IN` / Produção) no Ledger contábil.
    - Botões rápidos de incremento (`+1`, `+5`, `+10`, `+20`) e previsão do novo saldo em tempo real.
    - Link secundário para ajuste manual / inventário caso seja necessária retificação de balanço.
  - **4. Simplificação do Kanban - "Em Preparo" e Avanço Direto (`OrderBoard.tsx` & `OrderBoard.css`):**
    - Renomeada a aba e coluna de "Produção" para **"Em Preparo"**.
    - Ocultada a coluna "Em Entrega", mantendo pedidos com status `READY` agrupados na coluna "Em Preparo" para não sumirem da visualização.
    - Transição direta: pedidos em "Em Preparo" avançam imediatamente para "Concluído" com 1 toque.
  - **5. Seleção Múltipla e Transição de Pedidos em Lote (`OrderBoard.tsx`, `orders.service.ts`, `orders.controller.ts`):**
    - Backend: Implementado endpoint `@Patch("batch/status")` com transação atômica (`updateBatchStatus`), aplicando baixas e vendas caso o status de destino seja `COMPLETED`.
    - Frontend: Suporte a seleção individual via checkbox, long-press de 500ms no card e botão "Selecionar Todos" no cabeçalho da coluna ativa.
    - Barra flutuante de ações em lote (`.batch-action-bar`) com contador e botões dedicados de avanço coletivo de status.
  - **6. Atualização da Suíte de Testes E2E (`e2e/`):**
    - Adaptados Page Objects e testes Playwright (`OrderBoardPage.ts`, `02-order-lifecycle.spec.ts`, `03-mobile-gestures.spec.ts`) para a nova estrutura de 3 abas e transição direta.
- **Validação:** Compilação completa do monorepo com 100% de sucesso (`npm run build`) e suíte Playwright E2E 100% verde (10 passed).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-19] Resolução do BUG-006: Contenção de Scroll no Drawer do Carrinho, Taxa de Entrega e Ícone 🛒

- **Contexto:** Relatado pelo usuário que, ao interagir com o drawer do carrinho no `OrderForm`, o fundo da página de pedidos se movia; faltava a exibição da taxa de entrega e o total no drawer; e o ícone utilizado no botão era uma sacola de compras (`🛍️`) em vez de um carrinho (`🛒`).
- **Implementações Realizadas:**
  - **1. Bloqueio Estrito de Scroll no Body (`OrderForm.tsx`):**
    - Adicionado `useEffect` vinculado a `isCartDrawerOpen` que aplica `document.body.style.overflow = "hidden"` e `document.body.style.touchAction = "none"`, restaurando o comportamento padrão ao desmontar ou fechar o drawer.
  - **2. Contenção de Eventos Touch e Overscroll (`OrderForm.tsx` & `OrderForm.css`):**
    - Adicionado `onTouchMove` no overlay e `stopPropagation` no container do drawer.
    - Aplicadas as regras CSS `overscroll-behavior: contain; touch-action: none;` no overlay, cabeçalho e rodapé, e `touch-action: pan-y; -webkit-overflow-scrolling: touch;` na lista de itens para isolar o scroll internamente.
  - **3. Exibição da Taxa de Entrega e Total Consolidado (`OrderForm.tsx` & `OrderForm.css`):**
    - Adicionado bloco `.cart-drawer-pricing-summary` discriminando Subtotal, Taxa de Entrega (`deliveryFee`) e Total consolidado.
    - Atualizado o rótulo do botão de finalização para exibir o valor total com a entrega inclusa: `Finalizar Pedido (${formatCurrency(totalCartPrice + deliveryFee)}) ↓`.
  - **4. Padronização de Ícone para Carrinho de Compras (`OrderForm.tsx`):**
    - Substituído o emoji `🛍️` por `🛒` no botão flutuante e no título do drawer.
- **Validação:** Compilação do monorepo (`npm run build`) com 100% de sucesso e suíte Playwright E2E 100% verde (10 passed).
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-19] Resolução do BUG-007 e Refinamento do Carrinho e Seleção em Lote

- **Contexto:** Solicitação de refinamentos ergonômicos e correção de comportamento no Quadro de Pedidos e no formulário de pedidos:
  - No carrinho (`OrderForm`): adição de controle interativo com botões `+`/`-` e input numérico para ajuste dinâmico da taxa de entrega diretamente no drawer, e campo de observações para o modo descarte.
  - No Quadro de Pedidos (`OrderBoard`): eliminação da seleção nativa de texto no long-press (`user-select: none`); abas ocupando 100% da tela sem rolagem horizontal; remoção da barra flutuante inferior (`.batch-action-bar`) que cobria o FAB; inclusão de checkbox de seleção no cabeçalho e nos cards; e botões contextuais de avanço em lote no cabeçalho da coluna (`🍳 Em Preparo` e `✅ Concluir`).
  - Ajuste de altura do container do Kanban para `min-height: calc(100vh - 80px)` e `.board-column` com `height: fit-content;`, eliminando o overflow e rolagem fantasma contra o `BottomNavigation`.
- **Implementações Realizadas:**
  - **1. Edição da Taxa de Entrega no Drawer (`OrderForm.tsx` & `OrderForm.css`):**
    - Adicionado seletor numérico com botões `-` e `+` de incremento (`0.50`) e input direto no drawer, mantendo o total consolidado sincronizado em tempo real.
    - Adicionado campo de observação de linha única no modo descarte no drawer (`wasteNotes`).
  - **2. Desativação de Seleção de Texto em Cards (`OrderBoard.css`):**
    - Inserido `user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;` na classe `.order-card` e seus filhos, prevenindo ativação acidental da lupa e seleção de texto no long-press touch.
  - **3. Abas do Kanban sem Rolagem Lateral (`OrderBoard.css`):**
    - `.board-tabs` e `.tab-btn` atualizados com `width: 100%; flex: 1; min-width: 0;`, garantindo que as 3 abas caibam perfeitamente na viewport em qualquer dispositivo mobile sem scrollbar horizontal.
  - **4. Ajuste de Altura e Fim da Rolagem Excessiva (`OrderBoard.css`):**
    - Substituído `height: 100vh; overflow: hidden;` por `min-height: calc(100vh - 80px); box-sizing: border-box;` e `.board-column` com `height: fit-content;`.
    - Quando vazia, a coluna ocupa apenas o espaço do empty-state sem ultrapassar a tela; quando contém pedidos, expande naturalmente acompanhando o scroll da página.
  - **5. Ações em Lote no Cabeçalho da Coluna (`OrderBoard.tsx` & `OrderBoard.css`):**
    - Checkboxes contextuais: ocultos no estado padrão para manter a interface limpa, surgindo nos cards e no cabeçalho somente quando o modo de seleção é ativado via long-press (500ms).
    - Botões de lote no topo direito: `🍳 Em Preparo`, `✅ Concluir` e `✕ Cancelar`.
    - Remoção completa da barra flutuante inferior que colidia com o FAB de novos pedidos.
- **Validação:** Compilação de todos os pacotes com 100% de sucesso (`npm run build`) e suíte Playwright E2E 100% verde (10 passed).
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-19] Refinamento dos Botões de Transição e Criação Direta de Pedido via Drawer

- **Contexto:** Solicitação do usuário para:
  1. Remover emojis dos botões de mover pedidos para outras etapas no cabeçalho das colunas do Kanban.
  2. Transformar o botão principal da gaveta deslizante (Drawer do carrinho em `OrderForm`) em um disparador direto para salvar/criar o pedido, eliminando o comportamento intermediário de apenas rolar a página para o formulário no rodapé.
- **Implementações Realizadas:**
  - **1. Limpeza Tipográfica nos Botões de Ação em Lote (`OrderBoard.tsx`):**
    - Removidos os emojis decorativos `🍳`, `✅` e `📝` dos botões de transição em massa no cabeçalho da coluna (`Em Preparo (N)`, `Concluir (N)` e `Rascunho (N)`).
  - **2. Criação Imediata e Ações no Drawer (`OrderForm.tsx` & `OrderForm.css`):**
    - Botão `.btn-drawer-checkout` agora invoca diretamente `handleSave()`, criando o pedido ou registrando o descarte imediatamente com feedback de carregamento (`Salvando...`).
    - Exibe o valor total consolidado no próprio botão: `Criar Pedido (${formatCurrency(totalCartPrice + deliveryFee)})`.
    - **Cor Verde Padronizada:** O botão de criar pedido no drawer agora utiliza o mesmo verde padrão da finalização do pedido (`#2ecc71`, hover `#27ae60`), mantendo a identidade visual familiar.
    - **Botão Limpar Pedido no Drawer:** Inserido o botão `.btn-drawer-clear` ("Limpar Pedido" ou "Limpar Descarte"), executando `handleClearOrder()` e fechando o drawer após confirmação.
    - Fechamento suave do drawer em caso de sucesso (`setIsCartDrawerOpen(false)`) e redirecionamento de tela; caso ocorram warnings de estoque, fecha a gaveta e foca nos avisos para confirmação.
    - Estilização adicionada no CSS para `.cart-drawer-actions`, `.btn-drawer-clear`, `.btn-drawer-checkout:disabled` e variante `.btn-drawer-waste` para modo descarte.
### [2026-09-19] Implementação de Subcategorias Hierárquicas nos Produtos, Estoque e Pedidos

- **Contexto:** Com o cadastramento de ingredientes, insumos e embalagens como produtos no inventário interno, tornou-se fundamental organizar o catálogo em uma hierarquia de dois níveis (**Categoria Macro ➔ Subcategoria Opcional**). As categorias atuam como grandes agrupadores (ex: `Cookies`, `Insumos & Matérias-Primas`, `Bebidas`, `Embalagens`), enquanto as subcategorias organizam famílias de produtos (ex: dentro de `Cookies`: `Clássicos`, `Especiais & Recheados`, `Sazonais`).
- **Implementações Realizadas:**
  - **1. Banco de Dados & Prisma (`apps/api/prisma/schema.prisma`):**
    - Criado o modelo `Subcategory` com campos: `id`, `name`, `price` (preço padrão sugerido opcional), `observation`, `categoryId`, `createdAt` e `updatedAt`.
    - Estabelecido relacionamento 1:N entre `Category` e `Subcategory` com `onDelete: Cascade`.
    - Adicionada chave estrangeira opcional `subcategoryId` no modelo `Product` com `onDelete: SetNull`.
    - Gerada e aplicada com sucesso a migration `20260919155355_add_subcategories` no banco de dados.
    - Atualizado o script de seed (`seed.ts`) vinculando subcategorias realistas aos insumos e aos cookies vendíveis.
  - **2. Tipos Compartilhados (`libs/types/src/lib/types.ts`):**
    - Criadas as interfaces `Category` e `Subcategory` (com relacionamento de lista de subcategorias).
    - Criados os DTOs `CreateSubcategoryDto`, `UpdateSubcategoryDto`, `CreateCategoryDto`, `UpdateCategoryDto`.
    - Atualizado o modelo `Product` e seus DTOs (`CreateProductDto`, `UpdateProductDto`) para incluir `subcategoryId` e relação com `Subcategory`.
  - **3. Backend API NestJS (`apps/api/src/`):**
    - **Novo Módulo `SubcategoriesModule` (`subcategories.controller.ts`, `subcategories.service.ts`):** CRUD completo (`GET /subcategories`, `GET /subcategories/:id`, `POST /subcategories`, `PUT /subcategories/:id`, `DELETE /subcategories/:id`), ordenação alfabética e validação de existência de categoria vinculada.
    - **`CategoriesService`:** `findAll` agora inclui subcategorias ordenadas; exclusão desassocia produtos de ambas as chaves (`categoryId: null`, `subcategoryId: null`).
    - **`ProductsService`:** `findAll` e `findOne` incluem `category` e `subcategory`; criação e atualização aceitam e persistem `subcategoryId`.
    - Registrado `SubcategoriesModule` em `app.module.ts`.
  - **4. Frontend Mobile-First (`apps/mobile/src/`):**
    - **`Products.tsx` & `Products.css`:**
      - Agrupamento visual hierárquico: Categoria ➔ Subcategoria ➔ Grid de Cards.
      - Quando uma categoria não tem subcategorias (ou produtos sem subcategoria), os cards renderizam diretamente sob o cabeçalho da categoria, mantendo a tela limpa sem subtítulos vazios.
      - Modal de gerenciamento de subcategorias (criar, editar, excluir).
      - Modal de produtos com selects encadeados (Categoria filtra Subcategorias válidas) e auto-preenchimento do preço sugerido ao selecionar uma subcategoria precificada.
      - Menu FAB atualizado com ação dedicada `📂 Nova Subcategoria`.
    - **`Stock.tsx` & `Stock.css`:**
      - Agrupamento de estoque atualizado para a hierarquia Categoria ➔ Subcategoria ➔ Cards de saldo.
      - Ação de toque rápido no card para entrada contábil imediata (`+1`) preservada intacta.
    - **`OrderForm.tsx`:**
      - Agrupamento de produtos na grade de seleção de pedidos (tanto no modo normal quanto descarte) organizado por Categoria e Subcategoria.
    - **`Manufacturing.tsx` & `ProductRecipe.tsx`:**
      - Dropdowns `<select>` organizados com `<optgroup label="Categoria > Subcategoria">` para localização rápida de produtos finais e ingredientes.
    - **`Help.tsx`:**
      - Seção de ajuda e manual de uso atualizado com o novo conceito de categorias e subcategorias.
  - **5. Suíte de Testes Automatizados E2E com Playwright (`e2e/`):**
    - Criado teste `06-subcategories.spec.ts` cobrindo navegação via barra inferior, abertura do modal de subcategoria pelo FAB, cadastro de nova subcategoria, validação de renderização no DOM e exclusão com diálogo nativo.
- **Validação:**
  - Build do monorepo (`npm run build`) concluído com 100% de sucesso para todos os 4 projetos (`types`, `utils`, `mobile`, `api`).
  - Suíte completa de testes Playwright E2E executada com sucesso: 11 passed (incluindo autenticação, ciclo de pedidos, swipe mobile, histórico, descarte e subcategorias).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md), [docs/HISTORY.md](docs/HISTORY.md), `HARU_CONTROL_INDEX.md` e `walkthrough.md`.

### [2026-09-22] Especificação Técnica da Sugestão de Fornada Multi-Dias (Planejamento de Produção)

- **Contexto:** Alinhamento estratégico e modelagem do cálculo de previsão estatística de fornada para confeitarias artesanais. A demanda levantada pelo usuário estabeleceu que a produção precisa operar com horizonte flexível de planejamento (data alvo): em vez de calcular apenas a necessidade de hoje, o operador pode definir até que dia pretende estender a durabilidade da produção (ex: assar na segunda para cobrir segunda, terça e quarta-feira).
- **Especificações Formalizadas no Rascunho ([docs/DRAFT_SUGESTAO_FORNADA.md](docs/DRAFT_SUGESTAO_FORNADA.md)):**
  - **1. Horizonte Temporal Multi-Dias ($D_{\text{início}}$ a $D_{\text{alvo}}$):** Identificação dos dias no intervalo e soma das previsões pontuais de cada dia da semana individual (segundas, terças, etc.), respeitando a sazonalidade semanal.
  - **2. Algoritmo de Média Móvel Ponderada:** Ponderação decrescente das últimas 4 semanas para capturar aceleração ou queda de vendas em cada produto específico.
  - **3. Dedução de Estoque Físico e Necessidade Líquida:** Abatimento automático dos cookies já prontos em estoque e arredondamento para tamanho de assadeira/bandeja (batch size).
  - **4. Alerta de Validade (*Shelf Life*):** Verificação de prazo máximo de frescor (ex: 4 dias) com aviso caso a data alvo exceda o tempo ideal de consumo.
  - **5. Interface Mobile no Estoque (`Stock.tsx`):** Card colapsável com atalhos rápidos de período (`Hoje`, `Até Amanhã`, `Até Quarta`, `Fim de Semana`, `Personalizado`) e botão de 1 toque para lançamento direto de entrada no Ledger Contábil (`LedgerOperationType.IN`).
- **Documentação Atualizada:** [docs/DRAFT_SUGESTAO_FORNADA.md](docs/DRAFT_SUGESTAO_FORNADA.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-09-22] Implementação do Gerador de Mensagem de Divulgação de Cookies para WhatsApp

- **Contexto:** Necessidade operacional de gerar rapidamente uma mensagem padronizada e atraente para divulgação no WhatsApp dos cookies e produtos atualmente disponíveis no estoque da Haru Cookies, com suporte a saudações por horário, gancho contextual opcional e agrupamento por famílias de produtos.
- **Implementações Realizadas:**
  - **1. Banco de Dados & Prisma (`apps/api/prisma/schema.prisma`):**
    - Adicionado o campo `description String?` no modelo `Product`, permitindo que cada cookie tenha sua copy/descrição de venda gravada no catálogo.
    - Gerada e aplicada com sucesso a migration `20260922045012_add_product_description`.
    - Script de semente (`seed.ts`) atualizado com descrições realistas dos cookies artesanais e bebidas.
  - **2. Tipos Compartilhados (`libs/types/src/lib/types.ts`):**
    - Adicionado `description?: string | null;` na interface `Product` e nos DTOs `CreateProductDto`, `UpdateProductDto`.
  - **3. Backend NestJS (`apps/api/src/modules/products/`):**
    - `ProductsController` e `ProductsService` atualizados para receber, validar (`@IsOptional() @IsString()`) e persistir `description` na criação e atualização de produtos.
  - **4. Frontend Mobile - Gestão de Produtos (`Products.tsx`):**
    - Adicionado campo `<textarea>` para a descrição/copy de divulgação no modal de criação e edição de produtos.
  - **5. Componente Modal de Divulgação (`BroadcastMenuModal.tsx` & `.css`):**
    - **Saudação Inteligente:** Campo editável pré-preenchido conforme o horário (< 12h: "Bom dia", 12h às 17h: "Boa tarde", >= 18h: "Boa noite").
    - **Gancho Contextual:** Campo editável opcional (ex: citação de clima/chuva, datas especiais) que é completamente ignorado se mantido vazio, sem gerar linhas em branco adicionais.
    - **Checklist de Seleção:** Exibe apenas produtos vendáveis (`isSellable === true`), com pré-seleção automática dos itens com saldo positivo em estoque (`currentStock > 0`), botões rápidos para marcar/desmarcar e badges de saldo.
    - **Agrupamento & Formatação WhatsApp:** Agrupa produtos por Subcategoria/Categoria. Caso os produtos tenham preço uniforme (ex: `*Cookies Tradicionais R$8,00*`), exibe o valor no título da seção. Se os preços variarem dentro da subcategoria (ex: `*Cookies Especiais:*`), agrupa por faixas de preço (`*R$11,00*`, `*R$14,00*`). Cada item exibe `*{nome}* - {descrição}`.
    - **Rodapé Padronizado:** Inclui avisos de entrega, encomenda e o link oficial do catálogo (`https://wa.me/c/5511976952264`).
    - **Pré-visualização em Tempo Real & Cópia:** Caixa de preview ao vivo do texto final formatado e botão com cópia segura para a área de transferência (`navigator.clipboard` com fallback) e toast de feedback.
  - **6. Integração na Tela de Estoque (`Stock.tsx`):**
    - Adicionada a ação `📢 Divulgar Cookies Disponíveis` no topo do menu do `FloatingActionButton`.
    - Renderização do `BroadcastMenuModal` e do feedback visual via componente `Toast`.
  - **7. Suíte de Testes Automatizados E2E com Playwright (`e2e/`):**
    - Criado teste `07-broadcast-menu.spec.ts` validando o fluxo completo de ponta a ponta (acesso via FAB, preenchimento, preview reativo e cópia com toast).
    - Ajustado o tratamento assíncrono de aviso de estoque negativo em `OrderFormPage.ts` e `OrderHistoryPage.ts` (`waitFor`).
- **Validação:**
  - Build do monorepo (`npm run build`) concluído com 100% de sucesso para todos os 4 pacotes (`types`, `utils`, `api`, `mobile`).
  - Suíte completa de 12 testes E2E Playwright executada e aprovada com 100% de sucesso (27.9s).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md), [docs/HISTORY.md](docs/HISTORY.md) e `walkthrough.md`.

### [2026-09-22] Auditoria Técnica e Criação da PR #2 para Produção (`main` ➔ `production`)

- **Contexto:** Solicitação do usuário para verificar a segurança de atualizar a branch de produção (`production`) com todas as modificações acumuladas na branch `main` e, caso seguro, abrir a Pull Request correspondente.
- **Auditoria de Segurança Realizada:**
  - **1. Análise de Conflitos e Árvore Git:**
    - Ancestral comum validado (`9e399dc`).
    - Verificação via `git merge-tree origin/production origin/main` confirmando **zero conflitos** de merge.
  - **2. Análise das Migrations do Prisma (5 migrations acumuladas):**
    - `20260909132237_add_order_notify_field`: Adiciona coluna `notify` (default `true`).
    - `20260910025657_add_order_completed_at`: Adiciona coluna `completed_at` (nullable).
    - `20260917193214_add_stock_waste_fields`: Cria enum `WasteReason`, adiciona valor `WASTE` em `LedgerOperationType` e colunas `notes`/`waste_reason` (nullables).
    - `20260919155355_add_subcategories`: Cria tabela `subcategories` e adiciona chave estrangeira opcional `subcategory_id` em `products`.
    - `20260922045012_add_product_description`: Adiciona coluna `description` (nullable) em `products`.
    - **Veredito:** Todas as alterações são 100% aditivas e seguras, com zero risco de perda de dados ou quebra em produção.
  - **3. Infraestrutura & Deploy Coolify:**
    - `Dockerfile.api` executa automaticamente `npx prisma migrate deploy` no bootstrap.
    - Zero novas variáveis de ambiente obrigatórias exigidas.
  - **4. Integridade de Código:**
    - Build limpo do monorepo (`npx nx run-many --target=build --all --skip-nx-cache`) passou com 100% de sucesso para todos os projetos (`types`, `utils`, `api`, `mobile`).
- **Ação Executada:**
  - Criada Pull Request [#2](https://github.com/CesarRyudi/Haru-Control/pull/2) no GitHub: `chore(release): sincronizar produção com melhorias operacionais da Fase 2 e correções`.

### [2026-09-23] Validação Prática de BUG-005, BUG-006 e BUG-007 pelo Usuário

- **Contexto:** Confirmação explícita pelo usuário após testes práticos em ambiente de desenvolvimento de que as correções comportamentais e visuais implementadas resolveram completamente os problemas apontados.
- **Bugs Validados:**
  - `[BUG-005]`: Chips de seleção de motivo de descarte no `OrderForm` agora apresentam feedback visual claro de seleção (`.active`).
  - `[BUG-006]`: Rolagem da página ao fundo travada durante a abertura do drawer do carrinho, discriminação de taxa de entrega e total consolidado, e ícone do carrinho atualizado para `🛒`.
  - `[BUG-007]`: Supressão da seleção nativa de texto no long-press dos cards de pedidos, abas do Kanban 100% responsivas sem scroll horizontal, contenção da altura vertical da tela e botões de ação em massa integrados ao cabeçalho da coluna.
- **Documentação Atualizada:** `docs/BUGS.md`, `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-23] Implementação da Previsão de Demanda e Sugestão de Fornada Multi-Dias

- **Contexto:** Necessidade da confeitaria de planejar lotes de cookies que cubram múltiplos dias consecutivos de venda (ex: assar na segunda à noite para cobrir terça e quarta), com visibilidade clara da demanda individual por produto, dedução do estoque atual e checagem de matérias-primas.
- **Implementações Realizadas:**
  - **1. Tipos Compartilhados (`libs/types/src/lib/types.ts`):**
    - Criadas as interfaces `BakingSuggestionDayBreakdown`, `MissingIngredient`, `BakingSuggestionItem`, `BakingSuggestionResponse`, `StockInBatchItemDto` e `StockInBatchDto`.
  - **2. Backend API NestJS (`apps/api/src/modules/stock/`):**
    - **`BakingSuggestionService`:** Motor estatístico que analisa as últimas 4 semanas de pedidos concluídos (`COMPLETED`), aplicando média móvel ponderada decrescente (pesos 4, 3, 2, 1) para cada dia da semana do intervalo planejado, margem de segurança configurável (padrão 10%), dedução do saldo atual de estoque (`LedgerEntry`) e cálculo da necessidade líquida individual por sabor.
    - **Checagem Informativa de BOM:** Cruzamento com as receitas (`RecipeItem`), gerando lista detalhada de insumos em falta sem bloquear a produção.
    - **Entrada em Lote no Ledger Contábil (`StockService.addStockBatch`):** Criação atômica de múltiplos registros `STOCK_IN` via `prisma.$transaction`.
    - **`StockController`:** Adicionados endpoints `GET /stock/baking-suggestion` (com suporte a `startDate`, `targetDate` e `safetyMargin`) e `POST /stock/in/batch`.
    - **`StockModule`:** Registrado `BakingSuggestionService` em providers e exports.
  - **3. Frontend Mobile-First (`apps/mobile/src/`):**
    - **Componente `BakingSuggestionCard.tsx` & `BakingSuggestionCard.css`:**
      - Painel retrátil no topo da tela de Estoque com badge de contagem de cookies a fornar.
      - Seletor flexível de início: `📅 De Hoje` vs `🌙 A partir de Amanhã` (ex: assando à noite para os dias seguintes).
      - Chips de atalho rápido de data alvo: `Mesmo Dia`, `Até Amanhã`, `Até Quarta-feira`, `Fim de Semana (até Domingo)` e `Outra Data...` com seletor `<input type="date">`.
      - Exibição transparente da equação por produto: `Demanda (X) − Estoque (Y) = Assar (Z)`.
      - Accordion expansível com o discriminativo da demanda prevista de cada dia individual do período.
      - Alerta visual suave listando insumos em falta caso a cozinha não tenha ingredientes suficientes, sem travar a fornada.
      - Botão `📋 Copiar Resumo`: gera texto formatado com links e totais e copia instantaneamente para o clipboard com Toast de confirmação.
      - Modal `🔥 Fornar Sugestão`: permite conferir e ajustar as quantidades e lançar a entrada de estoque em lote no Ledger contábil.
    - **`Stock.tsx`:** Integrado o painel no topo da página de Estoque com recarregamento reativo automático dos dados.
  - **4. Suíte de Testes Automatizados E2E com Playwright (`e2e/`):**
    - Criado teste `08-baking-suggestion.spec.ts` validando o fluxo completo de ponta a ponta (renderização, alternância de início hoje/amanhã, presets, equação transparente, accordion dia a dia, cópia para WhatsApp e modal de fornada).
- **Validação:**
  - Build do monorepo (`npm run build`) concluído com 100% de sucesso para todos os 4 projetos (`types`, `utils`, `api`, `mobile`).
  - Suíte completa de 13 testes E2E Playwright executada e aprovada com 100% de sucesso (34.8s).
- **Documentação Atualizada:** `docs/TASKS.md`, `docs/HISTORY.md` e `HARU_CONTROL_INDEX.md`.

### [2026-09-24] Implementação de Pix Copia e Cola com Valor Exato e Integração na Comanda WhatsApp

- **Contexto:** Agilização do fechamento e recebimento de pedidos diretamente pelo WhatsApp e no Quadro de Pedidos (Kanban), eliminando a dependência de APIs bancárias externas e sem gerar complexidade de schema ou poluição visual na interface.
- **Implementações Realizadas:**
  - **1. Utilitário BR Code EMVCo (`libs/utils/src/lib/pix.ts`):**
    - Implementação da especificação oficial do Banco Central do Brasil para arranjos de pagamento Pix (EMVCo BR Code padrão).
    - Cálculo matemático de redundância cíclica `CRC16-CCITT` (polinômio `0x1021`, inicial `0xFFFF`) com padding de 4 caracteres hexadecimais em caixa alta.
    - Suporte a geração dinâmica com chave Pix (`harucookiesdf@gmail.com`), nome do recebedor (`HARU COOKIES`), cidade (`BRASILIA`), identificador de transação e valor exato formatado (`00.00`).
    - Exportado em `libs/utils/src/index.ts` e compartilhado no monorepo.
  - **2. Integração no Quadro de Pedidos (`apps/mobile/src/pages/OrderBoard.tsx` & `.css`):**
    - **Comanda WhatsApp:** O botão de cópia rápida da comanda (`📋`) agora anexa automaticamente ao final da mensagem o bloco formatado com o código Pix Copia e Cola referente ao valor total do pedido (`totalPrice + deliveryFee`).
    - **Botão Rápido no Card:** Adicionado botão `🔑` (`.btn-copy-pix`) ao lado do botão da comanda em cada card do Kanban, permitindo copiar exclusivamente o código Pix para a área de transferência com um único toque, com feedback visual via Toast.
    - **Modal de Detalhes:** Seção Pix no modal de detalhes com visualização monoespaçada do código, botão dedicado de cópia e QR Code gerado para leitura presencial.
    - **Fluxo Operacional Enxuto:** Conforme alinhado, a confirmação do pagamento ocorre de forma natural ao mover o pedido de `Rascunho` para `Em Produção`, mantendo a interface limpa e sem necessidade de migrações ou badges de pendência.
  - **3. Suíte de Testes Automatizados E2E (`e2e/specs/09-pix-payment.spec.ts`):**
    - Cobertura completa de ponta a ponta validando o botão `🔑` no card, validação da string EMVCo no clipboard (`000201...`, `br.gov.bcb.pix`, `HARU COOKIES`), inclusão do Pix na comanda copiada e QR Code / cópia no modal de detalhes.
- **Validação:**
  - Build limpo do monorepo (`npm run build`) concluído com 100% de sucesso (`types`, `utils`, `api`, `mobile`).
  - Suíte completa de 14 testes E2E Playwright executada e aprovada com 100% de sucesso.
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-24] Refinamento de UI/UX do Pix no Modal, Remoção de Botões no Card e Envio Isolado da Comanda

- **Contexto:** Solicitação do usuário para otimização de espaço visual no modal de detalhes do pedido (seção Pix excessivamente alta em telas mobile), remoção dos botões de cópia dos cards no Kanban para layout mais limpo, centralização da cópia de comanda dentro do modal e desvinculação do Pix da mensagem de confirmação (para que o Pix possa ser enviado como mensagem avulsa e independente no WhatsApp, facilitando a cópia/pagamento pelo cliente).
- **Implementações Realizadas:**
  - **1. Seção Pix Colapsável no Modal (`OrderBoard.tsx` & `OrderBoard.css`):**
    - Estado `isPixExpanded` com valor inicial `false` garantido ao abrir ou fechar o modal.
    - Quando colapsada (default), ocupa apenas uma linha compacta contendo o valor total `🔑 Pix Copia e Cola (R$ XX,XX)`, botão `📋 Copiar Código` e badge interativo `▼ QR Code`.
    - Ao tocar no cabeçalho ou no badge, expande suavemente exibindo o QR Code gerado em alta resolução e o bloco monoespaçado do código, com badge alternado para `▲ Fechar QR`.
    - Cópia do código via botão `📋 Copiar Código` isolada com `e.stopPropagation()` para não disparar expansão/recolhimento acidental.
  - **2. Limpeza dos Cards no Kanban (`OrderBoard.tsx`):**
    - Removidos completamente os botões de ação rápida (`.order-item-actions`, contendo `btn-copy` e `btn-copy-pix`) dos cards de pedidos.
    - A lista de itens dos cookies passa a ocupar a largura total do container, eliminando poluição visual no quadro.
  - **3. Botão Dedicado de Cópia da Confirmação no Modal (`OrderBoard.tsx` & `OrderBoard.css`):**
    - Adicionado botão `.btn-modal-copy-confirmation` (*"💬 Copiar Mensagem de Confirmação"*) em verde WhatsApp (`#25d366`) destacado na base dos totais do pedido, com feedback visual via Toast (*"Mensagem de confirmação copiada!"*).
  - **4. Restauração da Comanda Original sem Pix (`OrderBoard.tsx`):**
    - Removido o bloco `${pixBlock}` do gerador de texto em `handleCopyOrder()`, restaurando rigorosamente a mensagem original enxuta (*"Então são: ... Valor total: ... Certo?"*).
  - **5. Atualização da Suíte de Testes E2E (`e2e/specs/09-pix-payment.spec.ts`):**
    - Validação de ausência de botões nos cards, estado inicial colapsado no modal, cópia do código Pix, expansão do QR Code ao toque, cópia da mensagem de confirmação sem Pix e fechamento do modal.
- **Validação:**
  - `npx prisma generate` executado com sucesso sincronizando novos modelos com o cliente Prisma local.
  - Build limpo do monorepo (`npm run build`) concluído com 100% de sucesso (`types`, `utils`, `api`, `mobile`).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Correção do Padrão EMVCo BR Code do Pix Copia e Cola (Remoção da Tag 010212)

- **Contexto:** Identificada inconsistência técnica na geração do payload de Pix Copia e Cola: a inclusão indevida da tag `010212` (`Point of Initiation Method = 12`) indicava aos aplicativos bancários tratar-se de um QR Code Dinâmico (que exige URL de cobrança via API bancária). Como o Haru Control opera com QR Code Estático offline (chave Pix direta na subtag 01), os bancos rejeitavam o código com erro de formato ou QR code inválido.
- **Implementações Realizadas:**
  - **1. Utilitário BR Code (`libs/utils/src/lib/pix.ts`):**
    - Removida a emissão da Tag `01` (`010212`) para estrita conformidade com a especificação do Banco Central (Manual BR Code / EMVCo) para Pix Estático com valor fixo.
    - Adicionada sanitização de espaços em branco na chave (`key.replace(/\s+/g, "").trim()`) para prevenir falhas decorrentes de espaçamentos acidentais em variáveis de ambiente.
  - **2. Variáveis de Ambiente & Documentação (`.env.example`):**
    - Documentadas as variáveis `VITE_PIX_KEY`, `VITE_PIX_NAME` e `VITE_PIX_CITY`.
  - **3. Testes Unitários (`libs/utils/src/lib/pix.spec.ts`):**
    - Criados testes unitários validando a estrutura BR Code (início em `00020126`, ausência de `010212`, presença de `br.gov.bcb.pix`, chave, valor monetário formatado e cálculo do CRC16).
- **Validação:** Compilação de todos os pacotes concluída com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Auto-cópia da Confirmação do Pedido, Ordenação por Preço no Menu de Divulgação e Otimização do Pix

- **Contexto:** Solicitação do usuário para:
  1. Copiar automaticamente a mensagem de confirmação para a área de transferência no momento em que um pedido for criado no `OrderForm`, agilizando o envio imediato no WhatsApp.
  2. Ordenar as categorias e subcategorias na mensagem de divulgação e no checklist do modal pelo preço (do mais barato para o mais caro), criando um padrão uniforme de apresentação.
  3. Diagnóstico e otimização do código Pix Copia e Cola, removendo parâmetros redundantes na Tag 26 e padronizando txid estático (`***`).
- **Implementações Realizadas:**
  - **1. Auto-cópia da Confirmação de Pedido (`OrderForm.tsx`, `OrderBoard.tsx`, `libs/utils`):**
    - Criada a função compartilhada `formatOrderConfirmationMessage()` em `libs/utils/src/lib/utils.ts`.
    - `OrderForm.tsx`: Ao salvar o pedido (ou continuar com avisos), copia automaticamente a mensagem de confirmação formatada para o clipboard e redireciona com estado `{ toastMessage: "Pedido criado e confirmação copiada!" }`.
    - `OrderBoard.tsx`: Escuta `location.state?.toastMessage` exibindo feedback visual imediato via Toast; refatorado `handleCopyOrder` para utilizar o mesmo utilitário compartilhado.
  - **2. Ordenação por Preço no Menu de Divulgação (`BroadcastMenuModal.tsx`):**
    - `generateBroadcastText`: Categorias e subgrupos agora são ordenados estritamente pelo menor preço (ascendente, do mais barato ao mais caro), com desempate alfabético por nome.
    - Modal de Divulgação: Lista de produtos vendáveis (`sellableProducts`) também passa a ordenar os itens em ordem crescente de valor monetário.
  - **3. Otimização do Payload Pix (`OrderBoard.tsx`):**
    - Removida a subtag redundante `description: "Haru Cookies"` dentro da tag 26, eliminando espaços no campo e mantendo a identificação exclusivamente na tag 59 (`Merchant Name`).
    - Padronizado o identificador de transação estático para `txid: "***"`, compatível com 100% dos aplicativos bancários.
- **Validação:** Compilação de todos os pacotes concluída com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Conversão da Sugestão de Fornada para Modal Acionado pelo Menu Flutuante (FAB)

- **Contexto:** Solicitação do usuário para mover o painel de sugestão de fornada (que anteriormente ficava fixo no topo da página de estoque ocupando espaço vertical) para dentro de um modal sob demanda, acessível diretamente pelo menu do botão de ação flutuante (`FloatingActionButton`).
- **Implementações Realizadas:**
  - **1. Componente de Modal Responsivo (`BakingSuggestionModal.tsx` & `.css`):**
    - Criado componente `BakingSuggestionModal` com overlay com efeito blur, container animado (`bakingModalPop`), cabeçalho temático com badge de unidades a fornar, botão de fechar (`✕`), corpo com rolagem suave independente e rodapé com botões de fechar e fornar sugestão.
    - Suporte a fechamento ao clicar no backdrop e pela tecla `Escape`.
    - Ajustado o z-index do modal aninhado de registro de fornada no estoque (`.bake-modal-backdrop`, z-index 10000) para sobrepor com perfeição o modal de sugestão.
    - Re-exportação mantida em `BakingSuggestionCard.tsx` para compatibilidade retroativa integral.
  - **2. Integração no Menu Flutuante e Limpeza da Tela de Estoque (`Stock.tsx`):**
    - Removido o componente fixo do topo de `Stock.tsx`, permitindo visualização imediata da listagem de produtos e categorias do estoque sem rolagem preliminar.
    - Adicionada a ação `🍪 Sugestão de Fornada` ao menu de ações do `FloatingActionButton`.
    - Integração de estado `isBakingModalOpen` com recarregamento reativo dos dados ao abrir.
  - **3. Atualização dos Testes Automatizados E2E (`08-baking-suggestion.spec.ts`):**
    - Atualizado o fluxo de teste Playwright para abrir o FAB e selecionar "Sugestão de Fornada", mantendo todas as validações de horizonte, breakdown, cópia e lançamento no estoque ativas.
- **Validação:** Compilação de todos os pacotes concluída com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Atalhos de Datas Dinâmicos no Modal de Fornada e Otimização do Menu Flutuante (FAB)

- **Contexto:** Solicitação do usuário para:
  1. Substituir os botões fixos de presets por um seletor dropdown nativo idêntico ao utilizado nos Insights, calculando dinamicamente as opções com base no dia atual ("Até amanhã", "Até depois de amanhã (dia da semana)", etc.), abrangendo todos os dias da semana corrente até sábado (omitindo domingo, pois não há vendas).
  2. Remover as opções "Entrada de Estoque" e "Ajustar Estoque" do menu flutuante (FAB), visto que o fluxo já é acessado intuitivamente com um toque direto nos cards dos produtos.
- **Implementações Realizadas:**
  - **1. Atalhos Dinâmicos em Dropdown Nativo (`BakingSuggestionModal.tsx` & `.css`):**
    - Criado gerador `dynamicOptions` calculando automaticamente os dias úteis a partir de hoje/amanhã até o sábado da semana em curso.
    - Rótulos formatados fielmente: "Até amanhã (dia)", "Até depois de amanhã (dia)", "Até sábado", etc., com exclusão inteligente de domingos.
    - Seletor estilizado com o padrão `Insights.tsx` (`baking-period-select-wrapper` e `baking-period-select`), acompanhado de campo de data customizada quando "Outra data..." for selecionada.
  - **2. Simplificação do Menu Flutuante (`Stock.tsx`):**
    - Removidos os itens de menu redundantes `Entrada de Estoque` e `Ajustar Estoque`, mantendo `Divulgar Cookies Disponíveis`, `Sugestão de Fornada` e `Registrar Descarte / Perda`.
  - **3. Atualização dos Testes Automatizados E2E (`08-baking-suggestion.spec.ts`):**
    - Adaptada a asserção Playwright para interagir com o novo dropdown nativo de período dinâmico.
- **Validação:** Compilação de todos os pacotes concluída com 100% de sucesso (`npm run build`).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Resolução de BUG-008: Normalização Automática de Chaves Pix para Padrão Internacional E.164 (+55)

- **Contexto:** Identificado que aplicativos bancários rejeitavam o código Pix Copia e Cola gerado para chaves de telefone celular quando informadas sem o prefixo internacional `+55` (ex: `11976952264`). De acordo com a especificação técnica do DICT (Banco Central do Brasil), telefones exigem estritamente o formato E.164 (`+55XXXXXXXXXXX`). Na ausência do `+`, os bancos interpretavam o valor de 11 dígitos como um CPF e rejeitavam a transação.
- **Implementações Realizadas:**
  - **1. Normalizador de Chaves Pix (`libs/utils/src/lib/pix.ts`):**
    - Implementada a função `normalizePixKey()` com algoritmo de validação matemática de CPF (módulo 11).
    - Se a chave for composta por 10 ou 11 dígitos que não correspondam a um CPF válido, ou se começar com `55` sem o `+`, é automaticamente prefixada com `+55` (ex: `11976952264` ou `(11) 97695-2264` ➔ `+5511976952264`).
    - Chaves do tipo e-mail, EVP (UUID), CPF válido e CNPJ continuam preservadas sem alteração.
    - Integrada a normalização diretamente no ponto de entrada de `generatePixPayload()`.
  - **2. Fallback Seguro no Frontend (`OrderBoard.tsx`):**
    - Atualizado o valor padrão de `pixKey` para `+5511976952264` caso a variável `VITE_PIX_KEY` não seja fornecida.
  - **3. Testes Unitários (`libs/utils/src/lib/pix.spec.ts`):**
    - Testes unitários atualizados e expandidos cobrindo chaves com e sem `+55`, com caracteres especiais de máscara, e-mails, UUIDs, CNPJs e validação da subtag `0114+5511976952264`.
- **Validação:** Compilação do monorepo (`npm run build`) concluída com 100% de sucesso e testes validados via script de execução.
- **Documentação Atualizada:** `docs/BUGS.md`, `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Resolução de BUG-009: Correção do Endpoint de Sugestão de Fornada no Modal

- **Contexto:** Usuário reportou que, ao abrir o modal de Sugestão de Fornada na tela de Estoque (`/stock`), o aplicativo exibia imediatamente uma notificação de toast com erro: *"Erro ao carregar previsão de fornada."*.
- **Investigação & Causa Raiz:**
  - Durante a migração da sugestão de fornada de um card estático para o componente `BakingSuggestionModal.tsx`, a requisição foi configurada com o endpoint `GET /analytics/demand-forecast`.
  - A API NestJS não possui nenhum módulo ou controller em `/analytics`, pois o endpoint canônico está declarado em `StockController` (`apps/api/src/modules/stock/stock.controller.ts`) sob `@Get("baking-suggestion")`, acessível via `GET /stock/baking-suggestion`.
  - Além disso, `selectedOptionValue` inicializava como string vazia `""`, o que causava disparo de query prematura antes do período padrão ser atribuído.
- **Implementações Realizadas:**
  - **1. Correção do Endpoint (`BakingSuggestionModal.tsx`):**
    - Substituída a rota de chamada para `api.get("/stock/baking-suggestion", ...)`, alinhando os parâmetros `startDate` e `targetDate` com o backend.
  - **2. Inicialização Síncrona do Dropdown (`BakingSuggestionModal.tsx`):**
    - Extraída a função auxiliar `getDynamicOptions()` e inicializado o estado `selectedOptionValue` diretamente com o valor do preset padrão, evitando re-renders e chamadas duplicadas ou desordenadas na abertura do modal.
### [2026-09-25] Resolução de BUG-010: Isolamento de Scroll Mobile, Conflito de Overflow e Touch Lock no Modal de Fornada

- **Contexto:** Usuário identificou que, ao abrir o modal de Sugestão de Fornada no mobile, a rolagem dos cookies travava e/ou movia a página de Estoque ao fundo.
- **Investigação & Causa Raiz:**
  1. A classe herdada `.baking-suggestion-panel` continha `overflow: visible;`, sobrescrevendo o `overflow-y: auto;` de `.baking-modal-body` por especificidade CSS e destruindo o contêiner de rolagem.
  2. Como o contêiner `.baking-modal-container` é um flexbox vertical com limite de `90vh`, a ausência de `min-height: 0;` no elemento rolável impedia o encolhimento do flex item, extrapolando a altura e sendo cortado pelo `overflow: hidden` do modal.
  3. A aplicação de `document.body.style.touchAction = "none"` e de `onTouchMove stopPropagation` no contêiner suprimia o reconhecimento de gestos verticais (`pan-y`) em navegadores móveis.
- **Implementações Realizadas:**
  - **1. Remoção de Conflito de Overflow & Habilitação de Flex Shrink:**
    - Removida a propriedade `overflow: visible;` de `.baking-suggestion-panel` e removida a classe do JSX de `BakingSuggestionModal.tsx`.
    - Inseridos `flex: 1 1 auto; min-height: 0; overflow-y: auto;` em `.baking-modal-body`, `.bake-modal-body` e `.broadcast-modal-body`.
  - **2. Ajuste Fino de Eventos Touch:**
    - O lock do body agora restringe estritamente `document.body.style.overflow = "hidden"`, sem afetar o `touchAction` global da página.
    - Removido `onTouchMove stopPropagation` dos contêineres, liberando o arrasto touch vertical nativo dentro do modal.
    - Mantido `preventDefault()` condicional no overlay (`if (e.target === e.currentTarget)`) para impedir rolagem de fundo ao tocar fora.
- **Validação:** Compilação de todos os pacotes (`npm run build`) concluída com 100% de sucesso.
- **Documentação Atualizada:** `docs/BUGS.md`, `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Ajuste nos Atalhos de Fornada: Janela Fixa de 1 Semana (5 Dias Úteis à Frente)

- **Contexto:** Alinhamento com o usuário para evitar excesso de opções no seletor de datas: foi estabelecido que uma semana de horizonte operacional é o suficiente (exatamente 5 dias úteis de vendas à frente).
- **Implementações Realizadas:**
  - **1. Janela Rolante de 5 Dias Úteis (`BakingSuggestionModal.tsx`):**
    - Refatorada a função `getDynamicOptions()` para gerar estritamente os próximos 5 dias de vendas subsequentes à data inicial base (`baseStart`), ignorando domingos.
    - Qualquer que seja o dia atual (segunda, quarta, sexta ou sábado), a lista sempre oferece exatamente os próximos 5 dias úteis com formatação semântica ("Até amanhã", "Até depois de amanhã", "Até dia_da_semana (dd/mm)").
    - Opção "Outra data..." permanece disponível ao final para períodos maiores.
- **Validação:** Compilação de todos os pacotes (`npm run build`) concluída com 100% de sucesso.
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-25] Validação Prática de BUG-008 (Pix E.164) e Preparação de Sincronização com Produção

- **Contexto:** Confirmação prática pelo usuário da geração e aceite do Pix Copia e Cola nos aplicativos bancários, encerrando com 100% de sucesso todos os bugs reportados. Solicitação de sincronização da branch `main` com a branch de `production`.
- **Validações Práticas:**
  - **BUG-008 (Pix Internacional E.164):** Usuário testou no aplicativo bancário e confirmou que a chave telefônica com o prefixo internacional `+55` (`+5511976952264`) e payload EMVCo sem a tag 01 de QR dinâmico foi imediatamente reconhecida, processando o recebedor Haru Cookies e o valor exato.
- **Preparação de Release para Produção:**
  - Auditoria completa dos 11 commits acumulados em `main` subsequentes à PR #2.
  - O pacote a ser promovido para produção engloba:
    1. Resolução e blindagem de `BUG-005`, `BUG-006`, `BUG-007`, `BUG-008`, `BUG-009` e `BUG-010`.
    2. Suporte a cálculo de sugestão de fornada multi-dias no backend e no frontend com modal responsivo e atalhos dinâmicos calibrados para 5 dias úteis de vendas.
    3. Geração instantânea e colapsável de código Pix Copia e Cola com valor exato na comanda do Kanban.
    4. Auto-cópia inteligente de confirmação do pedido ao criar no `OrderForm`.
    5. Ordenação decrescente de produtos por preço na seleção de pedidos.
    6. Suíte de testes E2E e sanitizações de código.
- **Criação da Pull Request:**
  - Aberta a [Pull Request #3](https://github.com/CesarRyudi/Haru-Control/pull/3) (`main` ➔ `production`), totalizando 12 commits de melhorias e correções sem conflitos.
- **Documentação Atualizada:** `docs/BUGS.md`, `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-09-28] Resolução de BUG-011: Filtro por Data de Criação e Normalização Dinâmica da Fornada

- **Contexto:** Usuário reportou que, mesmo vendendo cerca de 6 cookies por dia na prática, a sugestão de fornada para uma semana inteira (5 dias úteis) sugeriu apenas 7 cookies no total. Além disso, identificou que os pedidos concluídos estavam sendo buscados e filtrados pela data de conclusão (`completedAt`) em vez da data de criação (`createdAt`).
- **Investigação & Causa Raiz:**
  1. **Filtro Inadequado por `completedAt`:** Pedidos concluídos com `completedAt` nulo eram sumariamente ignorados na query do Prisma (`completedAt: { gte: minHistoryDate }`). Pedidos concluídos dias após a criação tinham sua demanda atribuída ao dia de conclusão em vez do dia real da venda/consumo.
  2. **Denominador Fixo = 10 (`weightSum = 10`):** O algoritmo de média móvel ponderada acumulava pesos de 4 semanas passadas ($4 + 3 + 2 + 1 = 10$) sem verificar se a loja ou o produto existiam naquelas semanas. Se a loja possui dados de apenas 1 semana atrás ($w=1$), a venda de 6 cookies/dia era multiplicada por 4 e dividida por 10, gerando $2{,}4$ cookies/dia (redução artificial de 60%). Em 5 dias, a demanda prevista ficava em 12 cookies (+10% = 14); deduzindo o estoque de 7 cookies, a sugestão desabava para 7 cookies.
  3. **Ausência de Testes Unitários:** Não existia suíte de testes unitários para validar a exatidão matemática do algoritmo do `BakingSuggestionService`.
- **Implementações Realizadas:**
  - **1. Filtro e Agrupamento por `createdAt` com Conversão de Fuso Horário (`baking-suggestion.service.ts`):**
    - A query no Prisma agora filtra estritamente por `createdAt: { gte: minHistoryDate }`.
    - Criada a função `formatUtcDateToBrazilDateString(date)` que converte datas UTC para a data civil brasileira (`America/Sao_Paulo`, UTC-3), prevenindo deslocamentos de dia para pedidos noturnos.
  - **2. Normalização Dinâmica dos Pesos das Semanas (`baking-suggestion.service.ts`):**
    - Identificada a data do primeiro pedido registrado na loja (`earliestOrder`) e a data de criação do produto (`product.createdAt`).
    - Semanas passadas anteriores ao histórico da loja ou à criação do produto são ignoradas (`continue`), evitando divisão por semanas inexistentes.
    - Se a loja só possui dados da semana passada, o peso é normalizado por 4 ($24 / 4 = 6$), mantendo rigorosamente a previsão real de 6 cookies/dia. Para 5 dias ($6 \times 5 = 30$ + 10% = 33), com 7 em estoque, sugere 26 cookies (e nunca 7).
    - Adicionado fallback estatístico para produtos recém-lançados com menos de 7 dias de existência.
  - **3. Suíte de Testes Unitários Dedicada (`baking-suggestion.service.spec.ts`):**
    - Cobertura de testes unitários para: 1 semana de histórico (BUG-011), pedidos com `completedAt` nulo, 4 semanas completas (pesos 4, 3, 2, 1), cobertura de estoque excedente e arredondamento estrito para cima.
  - **4. Arredondamento Estrito para Cima (`Math.ceil`):**
    - Demanda total acumulada com margem de segurança (`totalDemand`) e sugestão a fornar (`suggestedBake`) agora utilizam `Math.ceil()`, expressando valores inteiros sem casas decimais na equação transparente da interface.
- **Validação:**
  - Compilação dos projetos `api` e `mobile` concluída com 100% de sucesso (`nx build api`, `nx build mobile`).
  - Execução dos testes matemáticos com 100% de aprovação.
- **Criação da Pull Request:**
  - Aberta a [Pull Request #4](https://github.com/CesarRyudi/Haru-Control/pull/4) (`main` ➔ `production`) para sincronizar a correção do `BUG-011` com o ambiente de Produção.
- **Documentação Atualizada:** `docs/BUGS.md`, `docs/TASKS.md` e `docs/HISTORY.md`.













### [2026-10-22] Implementação de Edição de Receitas (BOM) e Suporte a Peso/Rendimento Equivalente (Massas de 1600g e Pacotes de Insumos)

- **Contexto:** Necessidade operacional de:
  1. Permitir editar ingredientes já cadastrados em uma receita (alterar quantidade, unidade ou insumo sem precisar excluir e recriar).
  2. Resolver a limitação onde massas de cookies (que pesam em média `1600g` por batelada) só podiam ser adicionadas na receita dos cookies em quantidades inteiras de massas (`1 un`, `2 un`), impedindo informar que um cookie consome `60g` de massa; além de suportar compras de insumos (como farinha) em pacotes variados (`1kg`, `5kg`, `500g`).
- **Implementações Realizadas:**
  - **1. Banco de Dados & Prisma (`apps/api/prisma/schema.prisma`):**
    - Adicionados os campos opcionais `recipeYield Decimal? @map("recipe_yield") @db.Decimal(10, 4)` e `recipeYieldUnit String? @map("recipe_yield_unit")` no modelo `Product`.
    - Criada a migration `20261022214700_add_product_recipe_yield`.
    - Sincronizados tipos compartilhados em `libs/types/src/lib/types.ts`.
  - **2. Motor de Conversão de Unidades Baseado em Produto (`libs/utils/src/lib/unit-conversion.ts`):**
    - Criadas as funções `areProductUnitsCompatible`, `getCompatibleUnitsForProduct`, `convertProductQuantity`, `getParentRecipeBatchFactor` e `getRecommendedStepForUnit`.
    - Quando uma Massa possui peso/rendimento configurado (ex: `1600 g`), o sistema habilita automaticamente `g`, `kg` e `mg` quando ela é selecionada como ingrediente de um Cookie, convertendo `60 g` para `0,0375 un` (se a massa estiver em `un`) ou aplicando o fator de batelada `1600` (se a massa estiver em `g`/`kg`).
    - Criada suíte de testes unitários em `libs/utils/src/lib/unit-conversion.spec.ts`.
  - **3. Backend API NestJS (`apps/api/src/modules/`):**
    - `ProductsController` & `ProductsService`: Adicionado DTO `UpdateRecipeItemDto` e endpoint `PATCH /products/:id/recipe/:recipeItemId` (`updateRecipeItem`) para edição de itens da receita, além de suporte a `recipeYield` e `recipeYieldUnit` no CRUD de produtos.
    - `ManufacturingService`, `BakingSuggestionService` e `StockService.calculateProductCost`: Atualizados para utilizar `convertProductQuantity` e `getParentRecipeBatchFactor`, garantindo precisão contábil no consumo de estoque, previsão de insumos faltantes e custo de ficha técnica.
  - **4. Frontend Mobile-First (`apps/mobile/src/pages/`):**
    - **`ProductRecipe.tsx`:**
      - Adicionado painel no topo **"⚖️ Peso / Rendimento da Receita"** permitindo definir o peso equivalente de 1 receita/unidade (ex: `1600 g`), com botão inteligente **"⚡ Usar soma dos ingredientes desta receita"** que calcula automaticamente o peso total em gramas dos insumos da massa.
      - Cards de ingredientes da receita agora são clicáveis (com botão `✏️`), abrindo o modal **"Editar Ingrediente"** com quantidade, unidade e insumo preenchidos.
      - Adicionados botões rápidos de gramatura (`30g`, `50g`, `60g`, `80g`, `100g`, `150g`, `200g`) e preview detalhado mostrando quantas porções/cookies 1 receita da massa rende (ex: *1 receita de 1600g rende ~26,7 porções de 60g*).
    - **`Products.tsx`:**
      - Adicionados campos de Peso/Rendimento Equivalente no modal de Produto e badge informativo `⚖️ 1 un = 1600g` nos cards.
    - **`Stock.tsx`:**
      - Modal de **Entrada de Estoque** atualizado com seletor de unidade compatível (`kg`, `g`, `L`, `ml`) e botões rápidos de pacotes (`📦 Pacote 500g`, `📦 Pacote 1kg`, `📦 Pacote 2kg`, `📦 Pacote 5kg`), convertendo automaticamente para a unidade de estoque do insumo.
  - **5. Suíte de Testes Unitários & E2E (`jest.config.js`, `unit-conversion.spec.ts`, `products.service.spec.ts` e `10-recipes-yield.spec.ts`):**
    - Configurado `jest.config.js` na raiz com `ts-jest` e mapeamento de aliases do monorepo (`@haru-control/*`).
    - Criados testes unitários para conversão de unidades/rendimento (`unit-conversion.spec.ts`) e para os serviços de produtos, receitas, custo BOM e baixa proporcional na manufatura (`products.service.spec.ts`).
    - Criado teste E2E Playwright (`e2e/specs/10-recipes-yield.spec.ts`) cobrindo a definição de peso de 1600g na Massa, adição de 60g na receita do Cookie e edição do ingrediente para 80g.
- **Validação:** Build completo do monorepo (`npm run build`) e todas as 4 suítes de testes unitários Jest executadas com 100% de sucesso (20/20 testes aprovados).
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-10-27] Entrada Simples de Massa no Estoque com Rendimento Equivalente Dinâmico

- **Contexto:** Solicitação do usuário para simplificar a entrada de estoque de massas que possuem peso/rendimento de receita cadastrado (ex: 1600g), permitindo lançar a produção de uma ou mais receitas em 1 toque diretamente em gramas (ou unidades), sem valores fixos ou hardcoded.
- **Implementações Realizadas:**
  - **1. Dinamicidade Total via Metadados do Produto (`product.recipeYield` e `product.recipeYieldUnit`):**
    - Nenhum valor é fixo ou hardcoded. Cada produto possui seu próprio rendimento cadastrado no banco PostgreSQL (`recipe_yield Decimal(10,4)` e `recipe_yield_unit String`).
    - Se a massa for cadastrada com estoque em `g` e rendimento de `1600 g`, as movimentações no Ledger são gravadas estritamente em gramas reais (`1600.0000`, `3200.0000`, `-60.0000`), sem frações decimais contábeis.
  - **2. Motor de Conversão de Unidades (`libs/utils/src/lib/unit-conversion.ts`):**
    - Implementada a função `convertQuantityBetweenUnits(quantity, fromUnit, toUnit, product)` permitindo conversões diretas e bidirecionais entre quaisquer duas unidades suportadas pelo produto (ex: `1600 g` ↔ `1 un`, `3200 g` ↔ `2 un`, `1.6 kg` ↔ `1600 g`).
    - Expandida a suíte de testes unitários Jest em `unit-conversion.spec.ts`.
  - **3. Modal de Entrada de Estoque (`apps/mobile/src/pages/Stock.tsx`):**
    - **Abertura Inteligente:** Quando o produto selecionado possui rendimento cadastrado (ex: `1600 g`), o modal já abre pré-preenchido com a quantidade do rendimento e a unidade correspondente, com o atalho `🥣 1 Receita (X g)` ativo.
    - **Painel de Atalhos Rápidos da Receita (`.yield-preset-box`):** Adicionados botões de 1 toque: `🥣 1 Receita`, `🥣 2 Receitas` e `🥣 ½ Receita`, adaptando-se dinamicamente ao peso do produto cadastrado.
    - **Auto-conversão no Dropdown:** Ao alternar a unidade no select (`g` ↔ `un` ↔ `kg`), o valor preenchido se converte automaticamente preservando a equivalência sem exigir redigitação.
    - **Correção de Label e Step:** O label do campo agora reflete a unidade ativa (`Quantidade a adicionar (${entryUnit})`) e os botões `+/-` usam o step calibrado da unidade (`getRecommendedStepForUnit`).
    - **Incrementos Contextuais:** Disponibilizados botões de incremento calibrados para a unidade em uso.
  - **4. Calibração Semântica dos Badges e Rótulos (`Stock.tsx`, `Products.tsx` & `ProductRecipe.tsx`):**
    - Rótulos ajustados para diferenciar produtos em unidades inteiras (`1 un = X g`) de produtos cuja unidade base de estoque já é gramas (`1 receita = X g`), evitando a ambiguidade `1 g = 1600g`.
    - No card de estoque da massa quando em gramas, exibe a estimativa convertida em receitas (ex: `(~2 receitas)`).
  - **5. Suíte de Testes Automatizados:**
    - Testes unitários Jest atualizados com 100% de sucesso (21/21 testes passando).
    - Teste Playwright E2E em `e2e/specs/10-recipes-yield.spec.ts` validando a entrada com presets de rendimento e saldo atualizado no estoque.
- **Validação:** Compilação completa do monorepo (`mobile`, `api`, `utils`, `types`) aprovada com 100% de sucesso.
- **Documentação Atualizada:** `docs/TASKS.md` e `docs/HISTORY.md`.

### [2026-10-27] Mapeamento de Tarefa: Unificação da Seleção de Receitas/Ingredientes com a Tela do Carrinho

- **Contexto:** Solicitação do usuário para alinhar e modernizar a experiência de montagem e seleção de receitas/ingredientes no Haru Control, reaproveitando a mesma tela/mecanismo de catálogo com carrinho (`OrderForm`) já utilizado nos pedidos e no estoque (descarte).
- **Mapeamento & Planejamento:**
  - Registrada nova tarefa na **Fase 2** de `docs/TASKS.md`: **Unificação da Seleção de Receitas / Ingredientes com a Tela do Carrinho (`OrderForm`)**.
  - **Objetivo:** Substituir a seleção unitária via modal com `<select>` em `ProductRecipe.tsx` pelo padrão visual de catálogo com categorias, subcategorias, cards de insumos, seleção com botões `+`/`-` e gaveta deslizante inferior (Drawer de Carrinho `🛒`), possibilitando montar ou editar a ficha técnica (BOM) com múltiplos ingredientes em lote com 1 toque.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-10-27] Triagem de BUG-012 e Mapeamento de Busca Frontend no Catálogo

- **1. Triagem do BUG-012 (Consumo de Estoque/Insumos Não Operante):**
  - **Contexto:** Usuário reportou que o consumo dos estoques não está funcionando.
  - **Triagem Técnica:** Invocada a skill `report-bug` com prioridade máxima. Investigação identificou que com a remoção da rota `/manufacturing` na Fase 2, as entradas de estoque (`/stock/in` e `/stock/in/batch` na sugestão de fornada e modal de item) registram exclusivamente `STOCK_IN` para o produto acabado. Elas não acionam a lógica de `MANUFACTURING_CONSUMPTION` para deduzir proporcionalmente os insumos/massas da receita (BOM), violando a ADR-03 e mantendo os saldos de matérias-primas estáticos.
  - **Registro:** Criado `BUG-012` em `docs/BUGS.md` com severidade `🔴 Alta` e espelhado no topo de `docs/TASKS.md`.
- **2. Mapeamento de Feature (Busca Textual Frontend no Catálogo):**
  - **Contexto:** Demanda do usuário para adicionar campo de pesquisa pelo nome dos itens no catálogo visual do `OrderForm` (utilizado em pedidos, histórico, descartes e na futura seleção de receitas).
  - **Estratégia:** Implementação client-side pura (filtragem reativa em tempo real com `filter`), sem requisições adicionais à API ou paginação, ocultando automaticamente grupos/categorias vazios.
  - **Registro:** Adicionado item ao checklist da Fase 2 em `docs/TASKS.md`.
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-10-27] Resolução do BUG-012: Consumo Automático de Receitas (BOM) nas Entradas de Estoque e Fornadas

- **Contexto:** Correção da falha onde entradas de produtos com receita (cookies, massas) no estoque (`/stock/in` e `/stock/in/batch`) não consumiam os ingredientes e matérias-primas no Ledger, mantendo o saldo dos insumos inalterado.
- **Implementações Realizadas:**
  - **1. Motor de Consumo de Receita no `StockService` (`apps/api/src/modules/stock/stock.service.ts`):**
    - Métodos `addStock` e `addStockBatch` atualizados para carregar a Ficha Técnica (`recipeItems`) dos produtos via Prisma.
    - Se o produto possui receita:
      - Calcula a necessidade exata de cada insumo convertendo unidades via `convertProductQuantity` e aplicando o `batchFactor` (`getParentRecipeBatchFactor`).
      - Em transação atômica (`prisma.$transaction`), gera lançamentos negativos de `MANUFACTURING_CONSUMPTION` para cada insumo e grava a entrada do produto como `MANUFACTURING_PRODUCTION`.
      - Detecta estoque insuficiente do ingrediente e anexa alertas na lista de `warnings` sem travar a operação (conformidade com ADR-01 e ADR-03).
    - Se o produto não possui receita: gera `STOCK_IN` simples (compra de matéria-prima ou embalagem).
  - **2. Controller e DTOs (`apps/api/src/modules/stock/stock.controller.ts`):**
    - Adicionado suporte a `notes?: string` no `StockInDto`.
    - Endpoints `POST /stock/in` e `POST /stock/in/batch` retornam `{ success: true, warnings }`.
  - **3. Feedback no Frontend (`Stock.tsx` & `BakingSuggestionModal.tsx`):**
    - Ao salvar a entrada rápida no estoque ou confirmar a fornada sugerida, o frontend consome os warnings e exibe Toast de aviso caso algum insumo esteja insuficiente/negativo.
  - **4. Suíte de Testes Automatizados Unitários (`products.service.spec.ts`):**
    - Cobertura de 3 novos testes unitários: produto sem receita (`STOCK_IN`), produto com receita consumindo massa e gotas proporcionalmente (`MANUFACTURING_CONSUMPTION` + `MANUFACTURING_PRODUCTION`), e fornada em lote com múltiplos produtos mistos (`addStockBatch`).
- **Validação:**
  - 100% de aprovação nos testes unitários Jest (`npm test`, 24/24 testes passando).
  - Typecheck estrito do TypeScript aprovado em `api` e `mobile` com zero erros.
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

### [2026-10-29] Higienização de Repositório, Segurança e Elevação para Padrão Internacional (SaaS EUA)

- **Contexto:** Execução do plano de higienização arquitetural e qualidade de código para elevar o repositório ao padrão internacional de engenharia sênior (SaaS nos EUA), eliminando red flags, logs poluentes e código morto, além de fortalecer tipagem e documentação técnica.
- **Implementações Realizadas:**
  - **1. Higienização de Rastros Locais, Segurança e Dados Sensíveis:**
    - `apps/api/src/main.ts`: Removido log com IP doméstico fixo (`192.168.15.100`).
    - `apps/api/src/modules/auth/auth.service.ts`: Substituído log de PIN em texto claro por `this.logger.debug("Tentativa de validação de PIN recebida")`.
    - `.env.example`: Anonimizada chave Pix para placeholder E.164 fictício (`+5511999999999`).
    - `SETUP.md`: Eliminados caminhos absolutos locais do Windows (`c:\Users\...`) e padronizados comandos de terminal em sintaxe multiplataforma (`bash`, `cp`).
    - `docs/DRAFT_SUGESTAO_FORNADA.md`: Higienizado link com URI absoluta do Windows.
  - **2. Remoção de Código Morto, Mocks e Artefatos de IA:**
    - Excluída página órfã `apps/mobile/src/pages/Manufacturing.tsx` e removido seu import não utilizado em `App.tsx`.
    - Excluído arquivo raiz abandonado `TODO.md`.
    - Excluído mock dummy `libs/ui/src/lib/ui.tsx` (`export const Button = () => null;`) e removida sua re-exportação em `libs/ui/src/index.ts`.
    - Movido `especificacao_sistema_pedidos.md` para `docs/SPECIFICATIONS.md` e higienizadas menções a IA ("GitHub Copilot") em prol de redação técnica de especificação funcional.
  - **3. Limpeza de Logs Dispersos (`console.log`):**
    - `apps/api/src/modules/products/products.controller.ts`: Removido log de criação de produto.
    - `apps/api/src/modules/products/products.service.ts`: Removido log de criação de produto.
    - `apps/api/src/modules/stock/stock.service.ts`: Instanciado `Logger` oficial do NestJS e convertidos logs brutos (`Adding stock`, `Adding stock batch`, `Adjusting stock`, `Recording waste`, `Recording waste batch`) para `this.logger.debug(...)`.
    - `apps/mobile/src/pages/OrderBoard.tsx`: Removidos logs de depuração de carregamento de pedidos em `loadOrders`.
  - **4. Tipagem TypeScript Estrita e Eliminação de `any`:**
    - Criados DTOs `CreateCategoryDto` e `UpdateCategoryDto` com decorators `class-validator` e `class-transformer` em `apps/api/src/modules/categories/dto/`.
    - Tipados controllers e services de categorias eliminando o uso de `any`.
    - Tipado endpoint `POST /orders/batch` com `CreateBatchOrderDto | CreateOrderDto[]`.
    - `libs/types`: Tipado `Order.items` estritamente como `OrderItem[]`, adicionada relação com `product?: Product | null` em `OrderItem`, e criada interface `InsightsMetrics` mapeando a resposta analítica consolidada.
    - `apps/mobile/src/pages/Insights.tsx`: Tipado estado `metrics` com `InsightsMetrics | null` eliminando `useState<any>`, e importada a função canônica `formatCurrency` de `@haru-control/utils` em substituição à implementação duplicada local.
  - **5. README Internacional (Padrão Sênior SaaS):**
    - Reescrito integralmente o `README.md` raiz em inglês técnico (US English).
    - Destaques arquiteturais detalhados: Accounting Ledger imutável (`LedgerEntry`), Motor de BOM com conversão de unidades multidimensionais, Gestos mobile e Kanban operacional com Pushover ACK, Testes E2E com Playwright POM no `Pixel 7`, e Arquitetura Monorepo Nx.
    - Instruções de setup limpas e links para os ADRs em `docs/ARCHITECTURE_DECISIONS.md`.
- **Validação & Testes:**
  - `npm test`: 4 suítes e 24 testes unitários aprovados com 100% de sucesso e zero poluição de `console.log` no terminal.
  - `npm run build`: Monorepo Nx (`types`, `utils`, `api`, `mobile`) compilado com 100% de sucesso e zero erros de compilação TypeScript.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

---

### [2026-10-30] Quick Wins de Engenharia e Padrão Internacional de Contratação (SaaS US)

- **Contexto:** Execução do pacote cirúrgico de Quick Wins resultante da auditoria técnica simulada para avaliação de contratação sênior internacional (SaaS nos EUA). Foco em eliminar vazamentos de dados pessoais, alinhar promessas técnicas do README com a implementação real, erradicar dependências externas desnecessárias, tipar contratos com TypeScript estrito e configurar a esteira de linting.
- **Implementações Realizadas:**
  - **1. Sanitização Completa de PII (Personally Identifiable Information) e Chave Pix:**
    - `BroadcastMenuModal.tsx`: Substituído link estático com telefone comercial por `VITE_CATALOG_URL` com fallback genérico (`https://wa.me/c/5511999999999`).
    - `OrderBoard.tsx`: Atualizado fallback de `pixKey` para `+5511999999999`.
    - `pix.ts`: Sanitizado comentário com número de telefone celular de exemplo.
    - `pix.spec.ts`: Atualizados testes unitários de geração de payload, normalização e cálculo de CRC16 utilizando número de teste neutro (`11987654321`).
    - `07-broadcast-menu.spec.ts`: Atualizada asserção do teste E2E Playwright para refletir o link genérico do catálogo.
    - `.env.example`: Adicionada e documentada a variável `VITE_CATALOG_URL`.
  - **2. Geração 100% Local de QR Code Pix (Eliminação de `api.qrserver.com`):**
    - Instalado pacote `qrcode.react` (4.2.0).
    - `OrderBoard.tsx`: Substituída a tag `<img src="https://api.qrserver.com/..." />` pelo componente vetorial local `<QRCodeSVG value={pixCode} size={140} level="M" className="pix-qr-image" />`.
    - Elimina vazamento de dados transacionais para serviços de terceiros e garante geração offline com zero latência de rede.
  - **3. Tipagem Estrita TypeScript e Eliminação de `any`:**
    - `OrderBoard.tsx`: Tipada interface `OrderCardProps` com `order: Order` canônico; tipados itens nas iterações do cartão e do modal com `OrderItem`; tipado parâmetro de `formatAckTime` com `Date | string | null | undefined`.
    - `orders.service.ts`: Criado tipo `OrderWithRelations = Prisma.OrderGetPayload<...>` e tipada a assinatura de `formatOrder(order: OrderWithRelations)`; tipada cláusula `where` com `Prisma.OrderWhereInput`, `dateFilter` com `Prisma.DateTimeFilter` e `updateData` com `Prisma.OrderUncheckedUpdateInput`, eliminando declarações com `any`.
  - **4. Alinhamento de Posicionamento no `README.md`:**
    - Atualizados headline e visão executiva para destacar com precisão técnica um **High-speed Mobile POS & Kitchen Display System (KDS)** com Ledger Contábil e BOM multi-dimensional.
    - Esclarecida a camada de proteção de quiosque de cozinha (PIN / biometria local no tablet).
    - Refletida a geração vetorial local do QR Code Pix via `qrcode.react`.
  - **5. Configuração Funcional de ESLint:**
    - Criado `.eslintrc.json` raiz integrando `@typescript-eslint` e `prettier` com regras limpas de análise estática.
    - Adicionado script `"lint": "eslint \"{apps,libs,e2e}/**/*.{ts,tsx}\""` no `package.json`.
    - Corrigidas pendências de linting (`prefer-const` em `baking-suggestion.service.ts` e `BakingSuggestionModal.tsx`, e remoção de imports e variáveis não utilizadas em `Customers.tsx`).
- **Validação & Testes:**
  - `npm test`: 4 suítes e 24 testes unitários Jest aprovados com 100% de sucesso.
  - `npx tsc --noEmit`: Zero erros de compilação em `apps/api` e `apps/mobile`.
  - `npm run lint`: Aprovado com zero erros na esteira de linting.
  - `npm run build`: Monorepo Nx compilado com sucesso para produção em ambos os targets (`api` e `mobile`).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).


---

### [2026-11-24] Redesign Completo de UI/UX — Design System "Haru Original" (Identidade da Mascote)

- **Contexto:** Redesign integral da interface mobile-first do Haru Control para eliminar a aparência genérica (gradientes roxos `#667eea`/`#764ba2`, cores primárias conflitantes entre páginas e uso excessivo de emojis) e alinhar todo o aplicativo à identidade visual oficial da mascote (`apps/mobile/public/icon.png`), elevando a usabilidade operacional diária no balcão e na cozinha.
- **Implementações Realizadas:**
  - **1. Design System & Tokens Centralizados (`apps/mobile/src/styles.css`, `apps/mobile/index.html`):**
    - Extraída a paleta real da mascote em tokens CSS semânticos (`:root`): fundo névoa aqua (`#F3FAFA`), superfície branca (`#FFFFFF`), Azul Quimono (`#3469A6`) como primária, Halo Turquesa (`#78D8D8` / `#16838D`) para acentos/foco/Pix, Cookie Dourado (`#FCC06C` / `#F4B95A`) para fornada e projeções, e Chocolate (`#2A170E`) como tinta tipográfica.
    - Adicionada tipografia `Plus Jakarta Sans` + `theme-color: #3469A6` em `index.html` e classes utilitárias `.haru-mascot-avatar` e `.haru-tabular`.
  - **2. Iconografia Vetorial (`lucide-react`) & Componentes Base (`libs/ui`, `BottomNavigation`):**
    - Instalado `lucide-react` no monorepo e substituídos os emojis da `BottomNavigation` (`ClipboardList`, `Users`, `Cookie`, `Package`, `History`) por ícones vetoriais com pílula ativa em azul suave.
    - Atualizados `FloatingActionButton` (suporte a `ReactNode` no ícone), `Toast` (posicionado acima da barra inferior mobile) e `NumberInput` para os novos tokens.
  - **3. Mascote Oficial & Redesign das Telas Principais:**
    - `PinLogin.tsx` / `.css`: Novo fundo radial suave da mascote com avatar oficial (`/icon.png`, 76px) em destaque no halo turquesa, botões em Azul Quimono e ícone `ShieldCheck`.
    - `OrderBoard.tsx` / `.css`: Header com mascote oficial (`/icon.png`, 38px), remoção de estilos inline, faixa operacional de resumo (`pedidos em fluxo ativo` + contador de alertas ACK pendentes), abas segmentadas em pílula, eliminação do *double-boxing* e de títulos duplicados de coluna, tags de canal (`Condomínio` vs `iFood`), lista de itens legível sem truncamento em 2 colunas, botões de ação com hierarquia `2:1` (`Avançar`/`Concluir` dominante + `Voltar` ghost) e modal de detalhes/Pix atualizado com ícones vetoriais.
    - `Stock.tsx` / `.css`: Header com mascote oficial (34px) e pill de itens negativos, nova barra de ações rápidas no topo (`Fornada`, `Cardápio`, `Perda`), campo de busca em tempo real e filtro rápido `Todos` / `Negativos` (preservando o FAB intacto), e conversão da caixa `.yield-preset-box` para o tom Cookie Dourado.
    - `Insights.tsx` / `.css`, `OrderForm.css`, `Products.css`, `Customers.css`, `CustomerFormModal.tsx`, `OrderHistory.css`, `Help.css`, `BakingSuggestionModal.css`, `BroadcastMenuModal.css`: Unificação total da paleta, remoção de bordas arco-íris dos KPIs, card de Projeção Mensal em gradiente Azul Quimono → Turquesa com barra Cookie Dourado e nova paleta de gráficos Recharts.
- **Validação & Testes:**
  - `npm run build`: Monorepo Nx (`types`, `utils`, `api`, `mobile`) compilado com 100% de sucesso (4/4).
  - `npm test`: 4 suítes e 24 testes unitários Jest aprovados com 100% de sucesso.
  - `npx playwright test`: **16/16 testes E2E aprovados (39.4s)** em emulação mobile (`Pixel 7`), validando todos os fluxos ponta a ponta (Auth, Kanban, Swipe, Histórico, Descarte, Insights, Subcategorias, Divulgar Cardápio, Sugestão de Fornada, Pix e Rendimento de Receitas).
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).


---

### [2026-12-10] Hardening Pré-Produção, Z-Index Global e Fechamento Completo do Fluxo de Receitas (BOM)

- **Contexto:** Auditoria completa pré-produção e revisão ponta a ponta de todo o fluxo de Ficha Técnica / Receitas (BOM) antes do deploy para `production`. Corrigidos o bloqueador crítico de variáveis Vite no `Dockerfile.mobile`, o conflito global de `z-index` em modais, todos os bugs identificados no motor de receitas/rendimento/fornada, validação prática dos bugs pendentes (`BUG-011` e `BUG-012`) e adição das melhorias operacionais de cozinha em Dev.
- **Implementações Realizadas:**
  - **1. Deploy Seguro (`Dockerfile.mobile`):**
    - Declarados `ARG` e `ENV` para `VITE_PIX_KEY`, `VITE_PIX_NAME`, `VITE_PIX_CITY` e `VITE_CATALOG_URL` antes do build Vite, prevenindo queda nos fallbacks genéricos em produção no Coolify.
  - **2. Correção Global de `z-index`:**
    - Elevados `.modal-overlay`, `.order-modal-overlay` e `.cart-drawer-overlay` para `z-index: 2000` (`Products.css`, `Stock.css`, `Customers.css`, `OrderBoard.css`, `OrderForm.css`) acima de `BottomNavigation` e `FloatingActionButton` (`1000`), e `Toast.css` para `11000`.
  - **3. Utilitários & Tipagem (`libs/utils/src/lib/unit-conversion.ts`, `libs/types/src/lib/types.ts`):**
    - Criados `formatProductYieldBadge` e `formatStockYieldEquivalence` corrigindo exibição para `kg -> g` (ex: `1,6 kg` = `~1 receita`) e rendimento em `un` (ex: `20 un` = `~1 receita`, eliminando o bug `~400 un`).
    - Criado `calculateRecursiveBomCost` para cálculo recursivo de CMV descendo sub-receitas (Cookie ➔ Massa sem preço ➔ Insumos) com proteção contra ciclos.
  - **4. Backend: Integridade de Receitas, Cópia, CMV, Estorno & Fornada (`apps/api`):**
    - Migration aditiva `20261210221322_add_ledger_batch_id` adicionando `batch_id` indexado em `ledger_entries`.
    - `ProductsService` / `ProductsController`: validação de `quantity > 0`, bloqueio de auto-referência e ciclos indiretos (`A -> B -> A`), proteção contra alteração de `unit`/`recipeYield` que quebre receitas dependentes (`usedIn`), tratamento limpo de `P2003` na exclusão, `_count` (`recipeItems`/`usedIn`) nas listagens, e novos endpoints `GET /products/:id/recipe/details` (CMV, margem, peso, `usedIn`) e `POST /products/:id/recipe/copy` (`merge`/`replace`).
    - `StockService` / `StockController`: `batchId` vinculando `MANUFACTURING_PRODUCTION` e `MANUFACTURING_CONSUMPTION`, CMV recursivo em `getWasteHistory`, eliminação de N+1 queries em `getStockSnapshot()` via `groupBy`, e novos endpoints `GET /stock/history` e `POST /stock/ledger/:id/reverse` para estorno contábil imutável (ADR-01).
    - `BakingSuggestionService`: consolidação de demanda de insumos/massas compartilhados entre todos os cookies sugeridos (`consolidatedIngredients`, `batchesNeeded`, `batchesMissing`).
  - **5. Frontend Mobile (`Products.tsx`, `ProductRecipe.tsx`, `Stock.tsx`, `BakingSuggestionModal.tsx`):**
    - `Products.tsx`: busca, filtros (`Todos`, `Venda`, `Insumos`, `Com Receita`, `Sem Receita`), botão direto `Receita (N)` nos cards, opção `un` no rendimento e `Toast` no lugar de `alert()`.
    - `ProductRecipe.tsx`: visual Haru Original, ações de 1 toque (`+ Ingrediente`, `Copiar Receita`, `Rendimento`), resumo de **CMV / Margem / Peso**, busca + adição contínua de ingredientes, seção **"Usado como ingrediente em"**, modal **Copiar Receita** e grade em 1 coluna sem overflow horizontal.
    - `Stock.tsx`: abas `Entrada / Produção` vs `Ajuste de Saldo` no modal, preview ao vivo de baixa de insumos (BOM) destacando faltas, filtros rápidos, exibição correta de múltiplos avisos e modal **Histórico / Estornar**.
    - `BakingSuggestionModal.tsx`: painel consolidado de insumos/massas da fornada inteira e cópia para WhatsApp unificada sem duplicidades.
- **Validação & Testes:**
  - `npm run lint`: 0 erros.
  - `npm test` (Jest): 4 suítes e **32/32 testes unitários** aprovados (incluindo `BUG-011`, `BUG-012`, ciclos, integridade de unidade, CMV recursivo, consolidação de fornada e estorno atômico).
  - `npm run build`: 4/4 targets compilados com sucesso.
  - `npx playwright test`: **17/17 testes E2E** aprovados em emulação mobile (`Pixel 7`), validando `z-index`, CMV recursivo, cópia de receita, uso reverso, baixa real de insumos no PostgreSQL (`BUG-012`) e estorno atômico.
- **Documentação Atualizada:** [docs/BUGS.md](docs/BUGS.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

---

### [2026-12-11] Preparação para Antigravity Cloud (Remote Agents) & Integração `agent-toolkit` / `agent-context`

- **Contexto:** Preparação do repositório e do contexto cross-agent para execução no modo cloud do Antigravity (Remote Agents), alinhando a documentação canônica ao estado atual da Fase 2 e integrando o projeto à esteira `agent-toolkit` / `agent-context`.
- **Implementações Realizadas:**
  - **1. Regras & Bootstrap Cloud (`AGENTS.md`, `.agents/environment.json`, `.gitignore`):**
    - Criado `AGENTS.md` na raiz consolidando as regras de documentação, prioridade de bugs, autorização de commits/deploys, política de ambientes e comandos rápidos (removido `.agents/AGENTS.md` para evitar duplicação).
    - Criado `.agents/environment.json` com `install: "npm ci --legacy-peer-deps && npm run prisma:generate"` para inicialização automática em sandboxes remotos sem segredos.
    - Atualizado `.gitignore` para versionar `.agents/` (`environment.json` e `skills/`) e `HARU_CONTROL_INDEX.md`, mantendo `.gemini/` ignorado.
  - **2. Atualização de Contexto & Skills (`HARU_CONTROL_INDEX.md`, `docs/PROJECT_CONTEXT.md`, `.agents/skills/*`):**
    - Sincronizados o resumo da Fase 2, mapa de arquitetura (`OrderHistory`, `BakingSuggestionModal`, `BroadcastMenuModal`, Design System "Haru Original", remoção de `Manufacturing.tsx`) e variáveis `VITE_*`.
    - Ajustadas as skills `haru-control-init` e `report-bug` para instruções agnósticas de ferramenta e leitura de `.tk/` quando conectado.
  - **3. Integração `agent-toolkit` / `agent-context` (`tk-link`):**
    - Vinculado o repositório via `tk-link` (`.tk/` ➔ `agent-context/Haru-Control/` e ponte `CLAUDE.md` ➔ `AGENTS.md` em `.git/info/exclude`).
    - Preenchidos `agent-context/Haru-Control/repo-profile.md` e `agent-context/Haru-Control/REPO_MEMORY.md` seguindo o Token Diet (`<= 100` linhas).
- **Validação:** `npm run lint` (0 erros), `npm test` (32/32) e `npm run build` (4/4).
- **Documentação Atualizada:** [AGENTS.md](AGENTS.md), [HARU_CONTROL_INDEX.md](HARU_CONTROL_INDEX.md), [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

---

### [2026-12-11] Observabilidade & Logging Estruturado Padronizado (JSON no stdout, Vendor-Agnostic)

- **Contexto:** Padronização completa de observabilidade e logs estruturados no monorepo Nx (`apps/api` NestJS 10 + `apps/mobile` React 18/Vite 5) sem SDK proprietário de vendor — emitindo estritamente 1 JSON por linha no `stdout` em produção, pronto para Coolify Log Drain / Axiom e portável para VictoriaLogs/Loki.
- **Implementações Realizadas:**
  - **1. Dependências compatíveis com NestJS 10 e Node 18 (`package.json`):**
    - Instalados `nestjs-pino@^4.6.1`, `pino@^9.14.0`, `pino-http@^10.5.0` e `pino-pretty@^13.1.3` (`devDependency`), mantendo total compatibilidade com `Dockerfile.api` (`node:18.20-alpine`).
  - **2. Contrato de Log JSON & HTTP (`apps/api/src/common/logging/logger.config.ts`, `app.module.ts`, `main.ts`):**
    - Configurado `LoggerModule.forRoot({ pinoHttp: buildPinoHttpOptions() })`, `bufferLogs: true` no `NestFactory.create` e `app.useLogger(app.get(Logger))`.
    - Contrato garantido em produção (`NODE_ENV=production`): `service` (`SERVICE_NAME`, fallback `haru-control`), `env`, `level` legível em string (nunca número), `time` ISO-8601 (`pino.stdTimeFunctions.isoTime`), `source` (`backend` por padrão via `mixin`, sobrescrevível para `frontend` sem duplicação de chave), `msg`, campos HTTP (`requestId` lido de `x-request-id` ou gerado como UUID e devolvido no header de resposta, `method`, `path`, `statusCode`, `durationMs`) e `err` serializado (`type`, `message`, `stack`).
    - Redact obrigatório de `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `*.password`, `*.token`, `*.refreshToken`, `*.secret`, `*.apiKey` (e variantes no topo/aninhadas), sem logar `req.body` por padrão.
    - Rotas de healthcheck (`/health`, `/healthz`, `/api/health`) ignoradas no log automático de requests.
    - Output legível via `pino-pretty` em desenvolvimento (`NODE_ENV !== 'production'`).
    - Substituídos `console.log` em `apps/api/src/main.ts` e `console.error` em `apps/api/src/modules/orders/orders.service.ts` pelo logger estruturado (mantendo `apps/api/prisma/seed.ts` intacto).
  - **3. Filtro Global de Exceções (`apps/api/src/common/filters/all-exceptions.filter.ts`):**
    - Registrado via `APP_FILTER` no `AppModule`; loga exceções `5xx` como `error` e `4xx` como `warn` com `err`, `requestId`, `method`, `path` e `statusCode`, preservando o formato HTTP de erro padrão do NestJS e evitando vazamento de stack traces em respostas 500.
    - Adicionado tratamento estruturado para erros de `body-parser` (`413 Payload Too Large` e `400 Invalid JSON`) em `main.ts`.
  - **4. Ingestão Segura de Erros do Frontend (`apps/api/src/modules/client-logs/*`):**
    - Criado endpoint `POST /api/client-logs` com parser dedicado limitado a `4kb` (aceitando `application/json` e `text/plain` de `sendBeacon`), validação estrita de schema (rejeição de propriedades extras com `400`), verificação de tamanho de payload (`413`), rate limit em memória por IP (`30 req/min`, `429`) e sem confiar em headers/tokens, logando com `source: "frontend"`, `level: "error"`, `url`, `userAgent`, `message` e `stack`.
  - **5. Frontend Mobile (`apps/mobile/src/services/client-logger*.ts`, `components/ErrorBoundary.*`, `main.tsx`, `services/api.ts`):**
    - Criado `reportClientError` com sanitização de query params sensíveis na URL, truncamento abaixo de 4 KB, deduplicação por assinatura e limite de 10 erros/minuto por sessão, enviando via `navigator.sendBeacon` com fallback `fetch(..., { keepalive: true })`.
    - Ativo quando `VITE_CLIENT_LOGS_ENABLED=true` ou em build de produção (`import.meta.env.PROD`, podendo ser desativado com `false`).
    - Integrado em `ErrorBoundary` raiz (alinhado ao Design System "Haru Original") e listeners globais `error` e `unhandledrejection` em `main.tsx`.
  - **6. Ambiente & Docker (`.env.example`, `Dockerfile.mobile`):**
    - Adicionadas variáveis `LOG_LEVEL`, `SERVICE_NAME` e `VITE_CLIENT_LOGS_ENABLED` ao `.env.example` e `ARG`/`ENV VITE_CLIENT_LOGS_ENABLED` no `Dockerfile.mobile`.
- **Validação & Testes:**
  - `npx tsc --noEmit` (API e Mobile): 0 erros.
  - `npm run lint`: 0 erros.
  - `npm test` (Jest): 6 suítes e **52/52 testes** aprovados (incluindo `observability.spec.ts` e `client-logger-core.spec.ts`).
  - `npm run build` (`nx run-many --target=build --projects=api,mobile`): 4/4 targets compilados com sucesso e output `NODE_ENV=production` validado em JSON no `stdout`.
- **Documentação Atualizada:** [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md), [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

---

### [2026-12-14] Seed Realista de Desenvolvimento com Cadeia Produtiva de Cookies em 4 Níveis (BOM Completo)

- **Contexto:** Evolução do script de povoamento de desenvolvimento (`apps/api/prisma/seed.ts`) para refletir a operação real da Haru Cookies de ponta a ponta — substituindo receitas diretas simples (cookie ➔ farinha) pela cadeia produtiva completa: **Matérias-Primas & Embalagens ➔ Recheios & Massas Base ➔ Massas Boleadas Congeladas (Freezer) ➔ Cookies Prontos (Forno/Balcão)**.
- **Implementações Realizadas (`apps/api/prisma/seed.ts`):**
  - **1. Hierarquia Real de Categorias & Subcategorias (7 categorias, 13 subcategorias, 73 produtos):**
    - `Insumos & Matérias-Primas` (`Farinhas & Secos`, `Chocolates & Cacau`, `Laticínios & Ovos`, `Pastas, Castanhas & Doces`, `Aromas, Corantes & Condimentos`) e `Embalagens` (`isPurchasable: true`).
    - `Recheios`: `Recheios Artesanais (Panela)` em gramas com `recipeYield` por panela (`Brigadeiro Tradicional` 450g, `Brigadeiro de Leite Ninho` 460g, `Brigadeiro de Pistache` 480g, `Creme de Cream Cheese` 400g) e `Recheios Porcionados Congelados` em unidades de 25g (`Nutella` e `Doce de Leite`).
    - `Massas Base`: 6 massas em lote de batedeira (`1 receita = 1600g` em `g`: Tradicional Baunilha, Cacau 100%, Cacau Black, Red Velvet, Canela/Churros e Cenoura).
    - `Massas Boleadas Congeladas`: 10 sabores porcionados e recheados no freezer (`Boleadas Clássicas`, `Boleadas Especiais & Recheadas`, `Boleadas Sazonais`).
    - `Cookies` (10 sabores vendáveis prontos com finalizações pós-forno) e `Bebidas Refrescantes & Chocolates` (8 bebidas sem café/álcool, 4 com receita).
  - **2. BOM Multi-Nível (36 receitas, 138 vínculos) & CMV Recursivo Validado (100% Autocontido):**
    - Helpers puros autocontidos (`convertProductQuantity`, `getParentRecipeBatchFactor`, `calculateRecursiveBomCost`) espelhando `libs/utils/src/lib/unit-conversion.ts`, garantindo conversão exata, CMV recursivo real nos 4 níveis (margens entre 65% e 81%) e execução direta dentro do container Docker de Dev no Coolify (`npm run seed`, sem depender de `libs/` ou `tsconfig.json`).
  - **3. Ledger Contábil Coerente & Calibrado com `batchId`, `WASTE` e `completedAt`:**
    - PRNG determinístico (Mulberry32) para reprodutibilidade total em dev e tipagem TypeScript estrita (zero `any` / zero warnings ESLint).
    - Produção em ondas sincronizada com 147 pedidos históricos concluídos (30 dias, com `completedAt`), gerando 1.748 lançamentos com `batchId` vinculando `MANUFACTURING_PRODUCTION` e `MANUFACTURING_CONSUMPTION` (compatível com o estorno atômico em `/stock`).
    - 8 descartes operacionais (`WASTE` com `BAKING_FAILURE`, `TASTING`, `DAMAGE` e `EXPIRED`) para popular Insights de Perdas.
    - Calibração realista do saldo final de hoje: 0–6 cookies prontos no balcão (2 sabores zerados para testar `BroadcastMenuModal` e `BakingSuggestionModal`), 4–26 massas boleadas congeladas no freezer (`Pistache Supremo` com 4 un para disparar alerta de falta), massas/recheios em estoque e 1 insumo crítico (`Pasta Pura de Pistache` em `0.15 kg`).
    - Produtos e clientes cadastrados com `createdAt` retroativo (35 dias atrás) para que o `BakingSuggestionService` contabilize integralmente o histórico de vendas de 30 dias sem descartar semanas anteriores.
    - 25 clientes fictícios sanitizados (sem PII real) e 11 pedidos ativos no Kanban (4 `PENDING`, 3 `READY`, 2 `DRAFT`, 2 `CANCELLED`).
- **Validação & Testes:**
  - Execução validada contra PostgreSQL 15 local via `npm run prisma:seed`, `npm run seed` e em diretório isolado espelhando o container `Dockerfile.api` do Coolify (sem `libs/` e sem `tsconfig.json`).
  - `npm run lint`: 0 erros (0 warnings no `seed.ts`).
  - `npm test` (Jest): 6/6 suítes, 52/52 testes aprovados.
  - `npm run build`: compilação completa de `api` e `mobile` com sucesso.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).

---

### [2026-12-16] Refinamentos de UX para BOM em 4 Níveis, Peso Recursivo e Teste E2E Completo da Cadeia de Cookies

- **Contexto:** Revisão ponta a ponta do cadastro e operação da cadeia produtiva em 4 níveis (Matérias-Primas ➔ Massa Base & Recheio Congelado ➔ Cookie Congelado ➔ Cookie Pronto), correção dos atritos de UX identificados, criação de teste E2E 100% via UI cobrindo o fluxo completo e inspeção visual manual em viewport mobile (`Pixel 7`).
- **Implementações Realizadas:**
  - **1. Peso Recursivo em Receitas Multi-Nível (`libs/utils/src/lib/unit-conversion.ts`, `ProductsService`, `ProductRecipe.tsx`):**
    - Implementado `calculateRecursiveBomWeightGrams` (com proteção contra ciclos e cobertura em `unit-conversion.spec.ts`), somando gramaturas de sub-receitas em contagem (`un`) — ex.: `Cookie Pronto` ➔ `Cookie Congelado` (`65g` Massa + `1 un` Recheio Congelado [`25g` Nutella]) = `90g`.
    - Integrado em `GET /products/:id/recipe/details` (`totalWeightGrams`) e exibido no card **Peso dos Itens** de `ProductRecipe.tsx`.
  - **2. Refinamentos de UX para Itens de Produção (`Products.tsx`, `ProductRecipe.tsx`, `Stock.tsx`, `Products.css`, `Stock.css`):**
    - Adicionado filtro rápido **`Produção`** (`!isSellable && !isPurchasable`) e badge dedicada **`Produção`** em `Products.tsx` e `Stock.tsx` (com quebra de linha nos chips no mobile).
    - Cards de produtos intermediários com preço `R$ 0,00` e receita agora exibem **`Custo via receita`** em `Products.tsx`, e o modal de produto traz orientações claras para preço `R$ 0,00` e uso de `recipeYield` apenas em receitas de lote.
    - Suavizada a dica de unidade `un` em `ProductRecipe.tsx` (ocultada para insumos compráveis e reformulada como nota neutra para não induzir cadastro de peso em itens unitários).
  - **3. Correções de UX/Layout do QA Visual Mobile (`Stock.tsx`, `Stock.css`, `ProductRecipe.tsx`, `BakingSuggestionModal.tsx`, `PinLogin.tsx`):**
    - **Barra de Ações do Estoque (2×2 no mobile):** `.stock-quick-actions-4` ajustado para `repeat(4, minmax(0, 1fr))` em telas maiores e grid `2×2` em `max-width: 480px`, eliminando o corte horizontal do botão `Perda` (`scrollWidth === clientWidth`).
    - **Histórico de Estoque Agrupado por Lote (`batchId`):** Limite da consulta sem filtro elevado de `50` para `150` (com filtro: `60`) e consumos `MANUFACTURING_CONSUMPTION` agrupados dentro do card `MANUFACTURING_PRODUCTION` correspondente por `batchId` sob toggle colapsável (`N insumos consumidos ▾`), mantendo exibição individual ao filtrar por um insumo específico.
    - **Card de Rendimento Condicional & Navegação para Sub-receitas (`ProductRecipe.tsx`):** Banner `"Peso / Rendimento da Receita"` agora aparece apenas quando há `recipeYield` customizado ou para intermediários sem ingredientes / em unidade de massa (`g`/`kg`), removendo redundância em cookies vendáveis; ingredientes que possuem receita própria ganharam botão `<BookOpen />` para abrir diretamente `/products/:childId/recipe`.
    - **Limpeza de Redundâncias em Modais (`BakingSuggestionModal.tsx`, `Stock.tsx`):** Removido botão duplicado `"🔥 Fornar Sugestão"` do corpo do modal (mantendo apenas o botão fixo no rodapé com `.btn-baking-bake-all`) e deduplicada a exibição de rendimento `1600g (1600 g)` no modal de Produção do Estoque (`Rendimento (1600 g):` + badge `1 receita = 1600g`).
    - **Feedback de Rede no Login (`PinLogin.tsx`):** Mensagem `"PIN inválido"` restrita a HTTP `401`; falhas de rede/servidor agora exibem `"Erro de conexão com o servidor. Verifique sua internet e tente novamente."`.
  - **4. Suíte E2E da Cadeia de 4 Níveis (`e2e/specs/11-cookie-production-chain.spec.ts`, `playwright.config.ts`):**
    - Novo teste Playwright 100% pela UI criando matérias-primas, massa base (`1600g`), recheio congelado (`25g` Nutella), cookie congelado (`65g` massa + `1 un` recheio) e cookie pronto (`1 un` congelado + embalagem), validando CMV/peso recursivos, ausência do banner redundante de rendimento, navegação direta de sub-receita, compras, produção sequencial com preview BOM, histórico agrupado por lote, saldos exatos no banco, venda no Kanban sem dupla baixa e estorno atômico.
    - Suporte opcional à env `PLAYWRIGHT_EXECUTABLE_PATH` em `playwright.config.ts` para ambientes com Chromium pré-instalado.
- **Validação & QA Manual:**
  - `npm run lint`: 0 erros (0 warnings nos arquivos alterados).
  - `npm test` (Jest): 6/6 suítes, **53/53 testes** aprovados.
  - `npm run build`: 4/4 targets (`types`, `utils`, `api`, `mobile`) compilados com sucesso.
  - `npm run test:e2e` (Playwright `Pixel 7`): **18/18 testes** aprovados.
  - Revalidação visual pós-correção em mobile (`Pixel 7`, `412×915`) confirmando zero overflow horizontal na barra 2×2 do Estoque, histórico de lote agrupado e expansível, receita de cookie limpa com atalho de sub-receita e modal de Sugestão de Fornada com botão único.
- **Documentação Atualizada:** [docs/TASKS.md](docs/TASKS.md) e [docs/HISTORY.md](docs/HISTORY.md).



