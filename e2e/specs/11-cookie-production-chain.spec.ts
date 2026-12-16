import { test, expect } from "../fixtures/base-test";

test.describe("Cadeia Produtiva Completa de Cookies em 4 Níveis (UI E2E)", () => {
  test("deve cadastrar pela UI Matérias-Primas -> Massa Base -> Recheio Congelado -> Cookie Congelado -> Cookie Pronto, produzir tudo em cadeia, validar baixas, CMV/Peso recursivos, venda e estorno", async ({
    orderBoard,
    orderForm,
    page,
  }) => {
    test.setTimeout(120000);

    const apiBase = process.env.VITE_API_URL || "http://localhost:3000";
    const ts = Date.now();

    // Nomes únicos por execução para rodar livremente múltiplas vezes em dev
    const farinhaName = `Farinha Cadeia ${ts}`;
    const manteigaName = `Manteiga Cadeia ${ts}`;
    const nutellaName = `Nutella Cadeia ${ts}`;
    const embalagemName = `Embalagem Cadeia ${ts}`;

    const massaName = `Massa Base Cadeia ${ts}`;
    const recheioName = `Recheio Nutella Congelado ${ts}`;
    const cookieCongeladoName = `Cookie Congelado Nutella ${ts}`;
    const cookieProntoName = `Cookie Pronto Nutella ${ts}`;

    await orderBoard.goto();

    // =========================================================================
    // 1. CADASTRO DOS 8 PRODUTOS 100% PELA UI DE PRODUTOS
    // =========================================================================
    await page.locator("button.bottom-nav-item", { hasText: "Produtos" }).click();
    await expect(page.locator(".products-page")).toBeVisible({ timeout: 10000 });

    const createProductViaUI = async (opts: {
      name: string;
      unit: string;
      price?: number;
      recipeYield?: number;
      recipeYieldUnit?: string;
      isSellable?: boolean;
      isPurchasable?: boolean;
    }) => {
      await page.locator("button.btn-header-new").click();
      const modal = page.locator(".modal", { hasText: "Novo Produto" });
      await expect(modal).toBeVisible();

      await modal.locator('input[type="text"]').first().fill(opts.name);
      await modal.locator("select.form-select").nth(0).selectOption(opts.unit);

      // Primeiro NumberInput = Preço; Segundo NumberInput = Rendimento da Receita
      const numberInputs = modal.locator(".number-input-container input");
      if (opts.price !== undefined) {
        await numberInputs.nth(0).fill(String(opts.price));
      }
      if (opts.recipeYield !== undefined) {
        await numberInputs.nth(1).fill(String(opts.recipeYield));
        if (opts.recipeYieldUnit) {
          await modal.locator("select.form-select").last().selectOption(opts.recipeYieldUnit);
        }
      }

      const sellableCheck = modal.locator('label', { hasText: "Pode ser vendido" }).locator('input[type="checkbox"]');
      const purchasableCheck = modal.locator('label', { hasText: "Pode ser comprado" }).locator('input[type="checkbox"]');

      if (opts.isSellable) {
        await sellableCheck.check();
      }
      if (opts.isPurchasable) {
        await purchasableCheck.check();
      }

      await modal.locator("button.btn-primary", { hasText: "Salvar" }).click();
      await expect(modal).not.toBeVisible({ timeout: 8000 });
    };

    // Nível 0 — Matérias-Primas & Embalagem
    await createProductViaUI({ name: farinhaName, unit: "kg", price: 8, isPurchasable: true });
    await createProductViaUI({ name: manteigaName, unit: "kg", price: 50, isPurchasable: true });
    await createProductViaUI({ name: nutellaName, unit: "kg", price: 60, isPurchasable: true });
    await createProductViaUI({ name: embalagemName, unit: "un", price: 0.8, isPurchasable: true });

    // Nível 1A — Massa Base (g, 1 receita = 1600g, preço 0)
    await createProductViaUI({
      name: massaName,
      unit: "g",
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: "g",
    });

    // Nível 1B — Recheio Congelado (un, preço 0, sem recipeYield)
    await createProductViaUI({ name: recheioName, unit: "un", price: 0 });

    // Nível 2 — Cookie Congelado / Boleado (un, preço 0, sem recipeYield)
    await createProductViaUI({ name: cookieCongeladoName, unit: "un", price: 0 });

    // Nível 3 — Cookie Pronto vendável (un, R$ 18,00)
    await createProductViaUI({
      name: cookieProntoName,
      unit: "un",
      price: 18,
      isSellable: true,
    });

    // Helper para abrir a ficha técnica de um produto pela busca em Produtos
    const openRecipeFromProducts = async (productName: string) => {
      await page.locator("button.bottom-nav-item", { hasText: "Produtos" }).click();
      await expect(page.locator(".products-page")).toBeVisible({ timeout: 10000 });
      await page.locator(".products-search-input").fill(productName);
      const card = page.locator(".product-card", { hasText: productName }).first();
      await expect(card).toBeVisible({ timeout: 5000 });
      await card.locator("button.btn-card-recipe").click();
      await expect(page.locator(".page-header h1")).toContainText("Receita", { timeout: 10000 });
    };

    // Helper para adicionar ingrediente pela UI na tela ProductRecipe
    const addIngredientViaUI = async (ingredientName: string, quantity: number, unit: string) => {
      await page.locator(".recipe-action-btn", { hasText: "Ingrediente" }).click();
      const modal = page.locator(".modal", { hasText: "Adicionar Ingrediente" });
      await expect(modal).toBeVisible();

      await modal.locator(".recipe-ing-search-input").fill(ingredientName);
      await modal.locator(".recipe-match-pill", { hasText: ingredientName }).first().click();

      // Seleciona unidade desejada e preenche quantidade
      await modal.locator("select.form-select").last().selectOption(unit);
      await modal.locator(".number-input-container input").fill(String(quantity));

      await modal.locator("button.btn-primary", { hasText: "Adicionar" }).click();
      await expect(modal).not.toBeVisible({ timeout: 8000 });
      await expect(page.locator(".products-grid")).toContainText(ingredientName);
    };

    // =========================================================================
    // 2. MONTAGEM DAS 4 RECEITAS (BOM MULTI-NÍVEL) + CONFERÊNCIA DE CMV & PESO
    // =========================================================================

    // 2A. Receita da Massa Base (1600g): 1000g Farinha (R$ 8,00) + 600g Manteiga (R$ 30,00) = R$ 38,00
    await openRecipeFromProducts(massaName);
    await addIngredientViaUI(farinhaName, 1000, "g");
    await addIngredientViaUI(manteigaName, 600, "g");
    await expect(page.locator(".recipe-summary-grid")).toContainText("38,00");
    await expect(page.locator(".recipe-summary-grid")).toContainText("1600 g");

    // 2B. Receita do Recheio Congelado (1 un): 25g Nutella = R$ 1,50 | Peso = 25 g
    await openRecipeFromProducts(recheioName);
    await addIngredientViaUI(nutellaName, 25, "g");
    await expect(page.locator(".recipe-summary-grid")).toContainText("1,50");
    await expect(page.locator(".recipe-summary-grid")).toContainText("25 g");

    // 2C. Receita do Cookie Congelado (1 un): 65g Massa (R$ 1,54375) + 1 un Recheio (R$ 1,50) = CMV R$ 3,04 | Peso recursivo = 90 g
    await openRecipeFromProducts(cookieCongeladoName);
    await addIngredientViaUI(massaName, 65, "g");
    await addIngredientViaUI(recheioName, 1, "un");
    await expect(page.locator(".recipe-summary-grid")).toContainText("3,04");
    await expect(page.locator(".recipe-summary-grid")).toContainText("90 g");

    // 2D. Receita do Cookie Pronto (1 un): 1 un Cookie Congelado (R$ 3,04375) + 1 un Embalagem (R$ 0,80) = CMV R$ 3,84 | Margem R$ 14,16 | Peso recursivo = 90 g
    await openRecipeFromProducts(cookieProntoName);
    await addIngredientViaUI(cookieCongeladoName, 1, "un");
    await addIngredientViaUI(embalagemName, 1, "un");
    await expect(page.locator(".recipe-summary-grid")).toContainText("3,84");
    await expect(page.locator(".recipe-summary-grid")).toContainText("14,16");
    await expect(page.locator(".recipe-summary-grid")).toContainText("90 g");
    // Cookie pronto vendável não exibe card redundante "Definir Peso (ex: 1600g)"
    await expect(page.locator(".recipe-yield-card")).toHaveCount(0);
    // Atalho direto para abrir a sub-receita do Cookie Congelado a partir do Cookie Pronto
    await page
      .locator(".product-card", { hasText: cookieCongeladoName })
      .locator(`button[title*="Abrir sub-receita"]`)
      .click();
    await expect(page.locator(".products-page")).toContainText(cookieCongeladoName, { timeout: 8000 });
    await expect(page.locator(".products-grid")).toContainText(massaName);

    // Confirma filtro "Produção" e texto "Custo via receita" na tela de Produtos
    await page.locator("button.bottom-nav-item", { hasText: "Produtos" }).click();
    await page.locator(".products-filter-chip", { hasText: "Produção" }).click();
    await page.locator(".products-search-input").fill(String(ts));
    await expect(page.locator(".product-card", { hasText: massaName })).toContainText("Custo via receita");
    await expect(page.locator(".product-card", { hasText: recheioName })).toContainText("Produção");
    await expect(page.locator(".product-card", { hasText: cookieCongeladoName })).toContainText("Produção");
    // Cookie Pronto (vendável) NÃO deve aparecer no filtro Produção
    await expect(page.locator(".product-card", { hasText: cookieProntoName })).toHaveCount(0);

    // =========================================================================
    // 3. OPERAÇÃO NO ESTOQUE: COMPRA -> MASSA -> RECHEIO -> CONGELADO -> FORNADA
    // =========================================================================
    await page.locator("button.bottom-nav-item", { hasText: "Estoque" }).click();
    await expect(page.locator(".stock-page")).toBeVisible({ timeout: 10000 });

    const stockModal = page.locator(".modal", { hasText: "Entrada de Estoque" });

    const stockInViaUI = async (
      productName: string,
      opts: {
        quantity?: number;
        expectedPreviewTexts?: string[];
        filterChip?: string;
      } = {}
    ) => {
      if (opts.filterChip) {
        await page.locator(".stock-filter-chip", { hasText: opts.filterChip }).click();
      } else {
        await page.locator(".stock-filter-chip", { hasText: "Todos" }).click();
      }
      await page.locator(".stock-search-input").fill(productName);
      const card = page.locator(".product-card", { hasText: productName }).first();
      await expect(card).toBeVisible({ timeout: 5000 });
      await card.click();

      await expect(stockModal).toBeVisible();
      if (opts.quantity !== undefined) {
        await stockModal.locator(".number-input-container input").fill(String(opts.quantity));
      }

      if (opts.expectedPreviewTexts && opts.expectedPreviewTexts.length > 0) {
        const preview = stockModal.locator(".stock-bom-preview");
        await expect(preview).toBeVisible({ timeout: 5000 });
        for (const text of opts.expectedPreviewTexts) {
          await expect(preview).toContainText(text);
        }
      }

      await stockModal.locator("button.btn-primary", { hasText: "Confirmar Entrada" }).click();
      await expect(stockModal).not.toBeVisible({ timeout: 8000 });
    };

    // 3A. Compra de Matérias-Primas (usando filtro Insumos)
    await stockInViaUI(farinhaName, { quantity: 5, filterChip: "Insumos" });
    await stockInViaUI(manteigaName, { quantity: 3, filterChip: "Insumos" });
    await stockInViaUI(nutellaName, { quantity: 2, filterChip: "Insumos" });
    await stockInViaUI(embalagemName, { quantity: 30, filterChip: "Insumos" });

    // 3B. Bater 1 Receita (1600g) de Massa Base (usando filtro Produção; modal já abre em 1600g!)
    await stockInViaUI(massaName, {
      filterChip: "Produção",
      expectedPreviewTexts: [farinhaName, "-1 kg", manteigaName, "-0.6 kg"],
    });

    // 3C. Porcionar 20 bolinhas de Recheio Congelado de Nutella (20 x 25g = -0.5 kg Nutella)
    await stockInViaUI(recheioName, {
      quantity: 20,
      filterChip: "Produção",
      expectedPreviewTexts: [nutellaName, "-0.5 kg"],
    });

    // 3D. Bolear e congelar 20 Cookies Congelados (-1300 g Massa Base, -20 un Recheio Congelado)
    await stockInViaUI(cookieCongeladoName, {
      quantity: 20,
      filterChip: "Produção",
      expectedPreviewTexts: [massaName, "-1300 g", recheioName, "-20 un"],
    });

    // 3E. Assar 10 Cookies Prontos (-10 un Cookie Congelado, -10 un Embalagem)
    await stockInViaUI(cookieProntoName, {
      quantity: 10,
      filterChip: "Venda",
      expectedPreviewTexts: [cookieCongeladoName, "-10 un", embalagemName, "-10 un"],
    });

    // Helper para consultar saldo exato de todos os 8 produtos no snapshot real do banco
    const getStockMap = async () => {
      const resp = await page.request.get(`${apiBase}/stock/snapshot`);
      expect(resp.ok()).toBeTruthy();
      const rows: Array<{ productName: string; currentStock: number }> = await resp.json();
      return new Map(rows.map((r) => [r.productName, Number(r.currentStock)]));
    };

    const stockAfterChain = await getStockMap();
    expect(stockAfterChain.get(farinhaName)).toBe(4); // 5 - 1
    expect(stockAfterChain.get(manteigaName)).toBe(2.4); // 3 - 0.6
    expect(stockAfterChain.get(nutellaName)).toBe(1.5); // 2 - 0.5
    expect(stockAfterChain.get(embalagemName)).toBe(20); // 30 - 10
    expect(stockAfterChain.get(massaName)).toBe(300); // 1600 - 1300
    expect(stockAfterChain.get(recheioName)).toBe(0); // 20 - 20
    expect(stockAfterChain.get(cookieCongeladoName)).toBe(10); // 20 - 10
    expect(stockAfterChain.get(cookieProntoName)).toBe(10); // +10

    // =========================================================================
    // 4. VENDA REAL DE 3 COOKIES PRONTOS (GARANTINDO QUE SÓ O COOKIE PRONTO BAIXA)
    // =========================================================================
    await orderForm.goto();
    await orderForm.addProduct(cookieProntoName, 3);
    await orderForm.fillAddress(`Apto Cadeia ${ts}`);
    await orderForm.setNotify(false);
    await orderForm.submit();

    // Avança o pedido de Rascunho -> Em Preparo -> Concluídos
    await orderBoard.changeTab("Rascunho");
    const orderCardDraft = page.locator(".order-card", { hasText: `Apto Cadeia ${ts}` }).first();
    await expect(orderCardDraft).toBeVisible({ timeout: 8000 });
    await orderCardDraft.locator("button.btn-advance").click();

    await orderBoard.changeTab("Em Preparo");
    const orderCardPrep = page.locator(".order-card", { hasText: `Apto Cadeia ${ts}` }).first();
    await expect(orderCardPrep).toBeVisible({ timeout: 8000 });
    await orderCardPrep.locator("button.btn-advance").click();

    await orderBoard.changeTab("Concluídos");
    await expect(page.locator(".order-card", { hasText: `Apto Cadeia ${ts}` }).first()).toBeVisible({
      timeout: 8000,
    });

    const stockAfterSale = await getStockMap();
    expect(stockAfterSale.get(cookieProntoName)).toBe(7); // 10 - 3 vendidos
    // Nenhum nível anterior sofre baixa duplicada na venda!
    expect(stockAfterSale.get(cookieCongeladoName)).toBe(10);
    expect(stockAfterSale.get(embalagemName)).toBe(20);
    expect(stockAfterSale.get(massaName)).toBe(300);
    expect(stockAfterSale.get(recheioName)).toBe(0);
    expect(stockAfterSale.get(nutellaName)).toBe(1.5);

    // =========================================================================
    // 5. ESTORNO DE UMA FORNADA EXTRA DE 5 COOKIES (DEVOLUÇÃO ATÔMICA DE INSUMOS)
    // =========================================================================
    await page.locator("button.bottom-nav-item", { hasText: "Estoque" }).click();
    await expect(page.locator(".stock-page")).toBeVisible({ timeout: 10000 });

    await stockInViaUI(cookieProntoName, {
      quantity: 5,
      filterChip: "Venda",
      expectedPreviewTexts: [cookieCongeladoName, "-5 un", embalagemName, "-5 un"],
    });

    const stockBeforeRev = await getStockMap();
    expect(stockBeforeRev.get(cookieProntoName)).toBe(12);
    expect(stockBeforeRev.get(cookieCongeladoName)).toBe(5);
    expect(stockBeforeRev.get(embalagemName)).toBe(15);

    await page.locator(".stock-quick-btn", { hasText: "Histórico" }).click();
    const histModal = page.locator(".stock-history-modal");
    await expect(histModal).toBeVisible();

    const batchRow = histModal.locator(".stock-history-row", { hasText: cookieProntoName }).first();
    await expect(batchRow).toBeVisible({ timeout: 5000 });
    const batchToggle = batchRow.locator("button.stock-history-batch-toggle");
    await expect(batchToggle).toContainText("2 insumos consumidos");
    await batchToggle.click();
    await expect(batchRow.locator(".stock-history-batch-list")).toContainText(cookieCongeladoName);
    await expect(batchRow.locator(".stock-history-batch-list")).toContainText(embalagemName);

    page.once("dialog", (d) => d.accept());
    await batchRow.locator("button.btn-reverse-entry").click();
    await expect(batchRow).toContainText("Estornado", { timeout: 8000 });

    const stockAfterRev = await getStockMap();
    expect(stockAfterRev.get(cookieProntoName)).toBe(7);
    expect(stockAfterRev.get(cookieCongeladoName)).toBe(10);
    expect(stockAfterRev.get(embalagemName)).toBe(20);
  });
});
