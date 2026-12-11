import { test, expect } from "../fixtures/base-test";

test.describe("Edição de Receitas e Peso/Rendimento Equivalente (Massa 1600g -> Cookie 60g)", () => {
  test("deve definir peso de 1600g em uma Massa, usar 60g dela na receita de um Cookie e editar para 80g", async ({
    orderBoard,
    page,
  }) => {
    await orderBoard.goto();

    // 1. Navega para Produtos pela barra inferior
    const navProducts = page.locator("button.bottom-nav-item", { hasText: "Produtos" });
    await navProducts.click();
    await expect(page.locator(".products-page")).toBeVisible({ timeout: 10000 });

    const timestamp = Date.now();
    const massaName = `Massa Base E2E ${timestamp}`;
    const cookieName = `Cookie Recheado E2E ${timestamp}`;

    // 2. Cria o produto Massa (em 'un')
    const fabButton = page.locator("button.fab-button");
    await fabButton.click();
    await page.locator(".fab-menu-item", { hasText: "Novo Produto" }).click();

    const newProductModal = page.locator(".modal", { hasText: "Novo Produto" });
    await expect(newProductModal).toBeVisible();
    await newProductModal.locator('input[type="text"]').first().fill(massaName);
    await newProductModal.locator("button.btn-primary", { hasText: "Salvar" }).click();
    await expect(newProductModal).not.toBeVisible({ timeout: 5000 });

    // 3. Abre a Massa para ir para a tela de Receita e definir Peso = 1600g
    const massaCard = page.locator(".product-card", { hasText: massaName });
    await expect(massaCard).toBeVisible({ timeout: 5000 });
    await massaCard.click();

    const editProductModal = page.locator(".modal", { hasText: "Editar Produto" });
    await expect(editProductModal).toBeVisible();
    await editProductModal.locator("button.btn-info-outline", { hasText: "Receita" }).click();

    // 4. Na tela de Receita da Massa, define o Peso / Rendimento de 1600g
    await expect(page.locator(".page-header h1")).toContainText("Receita");
    const defineYieldBtn = page.locator("button", { hasText: "Definir Peso" });
    await expect(defineYieldBtn).toBeVisible();
    await defineYieldBtn.click();

    const yieldModal = page.locator(".modal", { hasText: "Peso / Rendimento da Receita" });
    await expect(yieldModal).toBeVisible();
    await yieldModal.locator("button", { hasText: "1600g" }).click();
    await yieldModal.locator("button.btn-primary", { hasText: "Salvar Rendimento" }).click();
    await expect(yieldModal).not.toBeVisible({ timeout: 5000 });
    await expect(page.locator(".products-page")).toContainText("1600 g");

    // 5. Volta para Produtos e cria o Cookie
    await page.locator(".page-header button").first().click();
    await expect(page.locator(".page-header h1")).toHaveText("Produtos");

    await fabButton.click();
    await page.locator(".fab-menu-item", { hasText: "Novo Produto" }).click();
    await expect(newProductModal).toBeVisible();
    await newProductModal.locator('input[type="text"]').first().fill(cookieName);
    await newProductModal.locator("button.btn-primary", { hasText: "Salvar" }).click();
    await expect(newProductModal).not.toBeVisible({ timeout: 5000 });

    // 6. Abre a Receita do Cookie
    const cookieCard = page.locator(".product-card", { hasText: cookieName });
    await expect(cookieCard).toBeVisible({ timeout: 5000 });
    await cookieCard.click();
    await expect(editProductModal).toBeVisible();
    await editProductModal.locator("button.btn-info-outline", { hasText: "Receita" }).click();

    // 7. Adiciona a Massa na receita do Cookie usando 60g
    await fabButton.click();
    await page.locator(".fab-menu-item", { hasText: "Adicionar Ingrediente" }).click();

    const addIngModal = page.locator(".modal", { hasText: "Adicionar Ingrediente" });
    await expect(addIngModal).toBeVisible();

    const ingSelect = addIngModal.locator("select.form-select").first();
    await ingSelect.selectOption({ label: `${massaName} (Estoque em un • 1 un = 1600g)` });

    // Seleciona o preset de 60g
    await addIngModal.locator("button", { hasText: "60g" }).click();
    await expect(addIngModal).toContainText("0.0375 un no estoque");

    await addIngModal.locator("button.btn-primary", { hasText: "Adicionar" }).click();
    await expect(addIngModal).not.toBeVisible({ timeout: 5000 });

    // 8. Valida que o card do ingrediente aparece com 60 g e a conversão (0.0375 un no estoque)
    const recipeItemCard = page.locator(".product-card", { hasText: massaName });
    await expect(recipeItemCard).toBeVisible();
    await expect(recipeItemCard).toContainText("60 g");
    await expect(recipeItemCard).toContainText("0.0375 un no estoque");

    // 9. Clica no card do ingrediente para EDITAR de 60g para 80g
    await recipeItemCard.click();
    const editIngModal = page.locator(".modal", { hasText: "Editar Ingrediente" });
    await expect(editIngModal).toBeVisible();

    await editIngModal.locator("button", { hasText: "80g" }).click();
    await expect(editIngModal).toContainText("0.05 un no estoque");

    await editIngModal.locator("button.btn-primary", { hasText: "Salvar Alterações" }).click();
    await expect(editIngModal).not.toBeVisible({ timeout: 5000 });

    // 10. Valida que a receita foi atualizada para 80 g (0.05 un no estoque)
    await expect(recipeItemCard).toContainText("80 g");
    await expect(recipeItemCard).toContainText("0.05 un no estoque");

    // 11. Limpeza: remove o ingrediente da receita
    page.once("dialog", (d) => d.accept());
    await recipeItemCard.locator('button[title="Remover ingrediente"]').click();
    await expect(recipeItemCard).not.toBeVisible({ timeout: 5000 });
  });

  test("deve dar entrada de 1600 gramas no estoque de forma simples com presets de rendimento", async ({
    orderBoard,
    page,
  }) => {
    await orderBoard.goto();

    const timestamp = Date.now();
    const massaName = `Massa Estoque E2E ${timestamp}`;

    // 1. Cria a Massa em Produtos com Rendimento de 1600g
    const navProducts = page.locator("button.bottom-nav-item", { hasText: "Produtos" });
    await navProducts.click();
    await expect(page.locator(".products-page")).toBeVisible({ timeout: 10000 });

    const fabButton = page.locator("button.fab-button");
    await fabButton.click();
    await page.locator(".fab-menu-item", { hasText: "Novo Produto" }).click();

    const newProductModal = page.locator(".modal", { hasText: "Novo Produto" });
    await expect(newProductModal).toBeVisible();
    await newProductModal.locator('input[type="text"]').first().fill(massaName);
    await newProductModal.locator('input[type="number"]').last().fill("1600");
    await newProductModal.locator("button.btn-primary", { hasText: "Salvar" }).click();
    await expect(newProductModal).not.toBeVisible({ timeout: 5000 });

    // 2. Navega para Estoque
    const navStock = page.locator("button.bottom-nav-item", { hasText: "Estoque" });
    await navStock.click();
    await expect(page.locator(".stock-page")).toBeVisible({ timeout: 10000 });

    // 3. Localiza o card da Massa no estoque e valida o badge
    const stockCard = page.locator(".product-card", { hasText: massaName });
    await expect(stockCard).toBeVisible({ timeout: 5000 });
    await expect(stockCard).toContainText("1600g");

    // 4. Clica no card para abrir o modal de Entrada de Estoque
    await stockCard.click();
    const stockModal = page.locator(".modal", { hasText: "Entrada de Estoque" });
    await expect(stockModal).toBeVisible();

    // 5. Valida que o modal abriu com 1600g preenchido e preset de 1 Receita ativo
    const yieldBox = stockModal.locator(".yield-preset-box");
    await expect(yieldBox).toBeVisible();
    await expect(yieldBox).toContainText("1600 g");

    const btn1Receita = yieldBox.locator("button", { hasText: "1 Receita (1600g)" });
    await expect(btn1Receita).toBeVisible();
    await expect(btn1Receita).toHaveClass(/active/);

    // Valida o label do campo indicando gramas
    await expect(stockModal).toContainText("Quantidade a adicionar (g)");
    const qtyInput = stockModal.locator(".number-input-container input");
    await expect(qtyInput).toHaveValue("1600");

    // Valida atalho de 2 receitas
    const btn2Receitas = yieldBox.locator("button", { hasText: "2 Receitas (3200g)" });
    await btn2Receitas.click();
    await expect(qtyInput).toHaveValue("3200");
    await expect(btn2Receitas).toHaveClass(/active/);

    // Retorna para 1 receita (1600g)
    await btn1Receita.click();
    await expect(qtyInput).toHaveValue("1600");

    // Valida o preview do novo saldo (+1 un (~1600 g))
    await expect(stockModal).toContainText("Novo saldo previsto:");
    await expect(stockModal).toContainText("1 un");
    await expect(stockModal).toContainText("(~1600 g)");

    // 6. Confirma a entrada de 1600g
    await stockModal.locator("button.btn-primary", { hasText: "Confirmar Entrada" }).click();
    await expect(stockModal).not.toBeVisible({ timeout: 5000 });

    // 7. Valida que o card no estoque foi atualizado para 1 un (~1600 g)
    await expect(stockCard).toContainText("1 un");
    await expect(stockCard).toContainText("(~1600 g)");
  });

  test("BUG-012 & Ciclo Completo: produção com baixa real de insumos, CMV, cópia de receita, estorno e z-index de modais", async ({
    orderBoard,
    page,
  }) => {
    await orderBoard.goto();

    const ts = Date.now();
    const chocName = `Choc E2E ${ts}`;
    const massaName = `Massa Ciclo E2E ${ts}`;
    const cookieName = `Cookie Ciclo E2E ${ts}`;
    const copyCookieName = `Cookie Copia E2E ${ts}`;

    // Cria produtos via API autenticada para montar o cenário completo com precisão
    const apiBase = process.env.VITE_API_URL || "http://localhost:3000";
    const createProd = async (payload: Record<string, unknown>) => {
      const resp = await page.request.post(`${apiBase}/products`, { data: payload });
      expect(resp.ok()).toBeTruthy();
      return resp.json();
    };

    const choc = await createProd({
      name: chocName,
      unit: "kg",
      price: 80,
      isPurchasable: true,
    });
    const massa = await createProd({
      name: massaName,
      unit: "un",
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: "g",
    });
    const cookie = await createProd({
      name: cookieName,
      unit: "un",
      price: 15,
      isSellable: true,
    });
    const copyCookie = await createProd({
      name: copyCookieName,
      unit: "un",
      price: 15,
      isSellable: true,
    });

    // Receita da Massa: 500g de Chocolate (custo da massa = R$ 40,00)
    await page.request.post(`${apiBase}/products/${massa.id}/recipe`, {
      data: { childId: choc.id, quantity: 500, unit: "g" },
    });
    // Receita do Cookie: 60g Massa (R$ 1,50) + 20g Chocolate (R$ 1,60) = CMV R$ 3,10
    await page.request.post(`${apiBase}/products/${cookie.id}/recipe`, {
      data: { childId: massa.id, quantity: 60, unit: "g" },
    });
    await page.request.post(`${apiBase}/products/${cookie.id}/recipe`, {
      data: { childId: choc.id, quantity: 20, unit: "g" },
    });

    // 1. Verifica z-index no modal de Produtos (modal acima do FAB)
    await page.locator("button.bottom-nav-item", { hasText: "Produtos" }).click();
    await expect(page.locator(".products-page")).toBeVisible({ timeout: 10000 });
    await page.locator("button.btn-header-new").click();
    const newModalOverlay = page.locator(".products-page .modal-overlay");
    await expect(newModalOverlay).toBeVisible();
    const zComparison = await page.evaluate(() => {
      const overlay = document.querySelector(".products-page .modal-overlay");
      const fab = document.querySelector(".fab-container");
      const nav = document.querySelector(".bottom-nav");
      return {
        overlayZ: Number(getComputedStyle(overlay!).zIndex || 0),
        fabZ: Number(getComputedStyle(fab!).zIndex || 0),
        navZ: Number(getComputedStyle(nav!).zIndex || 0),
      };
    });
    expect(zComparison.overlayZ).toBeGreaterThan(zComparison.fabZ);
    expect(zComparison.overlayZ).toBeGreaterThan(zComparison.navZ);
    await newModalOverlay.locator("button.btn-secondary", { hasText: "Cancelar" }).click();

    // 2. Usa busca em Produtos e botão direto "Receita (2)" no card do Cookie
    await page.locator(".products-search-input").fill(cookieName);
    const cookieCard = page.locator(".product-card", { hasText: cookieName });
    await expect(cookieCard).toBeVisible();
    await cookieCard.locator("button.btn-card-recipe", { hasText: "Receita (2)" }).click();

    // Valida CMV recursivo (R$ 3,10 = 1,50 da Massa sem preço + 1,60 do Chocolate)
    await expect(page.locator(".recipe-summary-grid")).toBeVisible();
    await expect(page.locator(".recipe-summary-grid")).toContainText("3,10");

    // 3. Verifica "Usado como ingrediente em" na tela de receita da Massa
    await page.goto(`/products/${massa.id}/recipe`);
    await expect(page.locator(".recipe-used-in-card")).toBeVisible();
    await expect(page.locator(".recipe-used-in-card")).toContainText(cookieName);

    // 4. Copia a receita do Cookie para Cookie Cópia pela UI
    await page.goto(`/products/${copyCookie.id}/recipe`);
    await page.locator(".recipe-action-btn", { hasText: "Copiar Receita" }).click();
    const copyModal = page.locator(".modal", { hasText: "Copiar Receita" });
    await expect(copyModal).toBeVisible();
    await copyModal.locator("select.form-select").selectOption(cookie.id);
    await copyModal.locator("button.btn-primary", { hasText: "Copiar Receita" }).click();
    await expect(copyModal).not.toBeVisible({ timeout: 5000 });
    await expect(page.locator(".products-grid")).toContainText(massaName);
    await expect(page.locator(".products-grid")).toContainText(chocName);

    // 5. Vai para Estoque, dá entrada de 2kg Chocolate, produz 1 Massa (1600g) e 10 Cookies (BUG-012)
    await page.locator("button.bottom-nav-item", { hasText: "Estoque" }).click();
    await expect(page.locator(".stock-page")).toBeVisible({ timeout: 10000 });

    // Entrada de 2kg Chocolate
    await page.request.post(`${apiBase}/stock/in`, {
      data: { productId: choc.id, quantity: 2 },
    });
    await page.reload();
    await expect(page.locator(".stock-page")).toBeVisible({ timeout: 10000 });

    // Produz 1 Massa (1600g) pela UI e valida Preview BOM (-0.5 kg Chocolate)
    await page.locator(".stock-search-input").fill(massaName);
    await page.locator(".product-card", { hasText: massaName }).click();
    const stockModal = page.locator(".modal", { hasText: "Entrada de Estoque" });
    await expect(stockModal).toBeVisible();
    await expect(stockModal.locator(".stock-bom-preview")).toBeVisible({ timeout: 5000 });
    await expect(stockModal.locator(".stock-bom-preview")).toContainText(chocName);
    await expect(stockModal.locator(".stock-bom-preview")).toContainText("-0.5 kg");
    await stockModal.locator("button.btn-primary", { hasText: "Confirmar Entrada" }).click();
    await expect(stockModal).not.toBeVisible({ timeout: 5000 });

    // Produz 10 Cookies pela UI e valida Preview BOM (-0.375 un Massa, -0.2 kg Chocolate)
    await page.locator(".stock-search-input").fill(cookieName);
    await page.locator(".product-card", { hasText: cookieName }).click();
    await expect(stockModal).toBeVisible();
    await stockModal.locator(".number-input-container input").fill("10");
    await expect(stockModal.locator(".stock-bom-preview")).toContainText("-0.375 un");
    await expect(stockModal.locator(".stock-bom-preview")).toContainText("-0.2 kg");
    await stockModal.locator("button.btn-primary", { hasText: "Confirmar Entrada" }).click();
    await expect(stockModal).not.toBeVisible({ timeout: 5000 });

    // Confirma saldos reais no snapshot da API após produção (BUG-012)
    const snapAfterProdResp = await page.request.get(`${apiBase}/stock/snapshot`);
    const snapAfterProd: { productId: string; currentStock: number }[] = await snapAfterProdResp.json();
    const stockOf = (pid: string, list: { productId: string; currentStock: number }[]) =>
      list.find((s) => s.productId === pid)?.currentStock;

    expect(stockOf(cookie.id, snapAfterProd)).toBe(10);
    expect(stockOf(massa.id, snapAfterProd)).toBe(0.625);
    expect(stockOf(choc.id, snapAfterProd)).toBe(1.3);

    // 6. Estorna a produção dos 10 Cookies pelo modal Histórico e confirma devolução dos insumos
    await page.locator(".stock-quick-btn", { hasText: "Histórico" }).click();
    const histModal = page.locator(".stock-history-modal");
    await expect(histModal).toBeVisible();
    const cookieProdRow = histModal
      .locator(".stock-history-row", { hasText: cookieName })
      .first();
    await expect(cookieProdRow).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await cookieProdRow.locator("button.btn-reverse-entry").click();
    await expect(cookieProdRow).toContainText("Estornado", { timeout: 5000 });

    // Valida que Cookie voltou para 0, Massa voltou para 1 e Chocolate voltou para 1.5
    const snapAfterRevResp = await page.request.get(`${apiBase}/stock/snapshot`);
    const snapAfterRev: { productId: string; currentStock: number }[] = await snapAfterRevResp.json();
    expect(stockOf(cookie.id, snapAfterRev)).toBe(0);
    expect(stockOf(massa.id, snapAfterRev)).toBe(1);
    expect(stockOf(choc.id, snapAfterRev)).toBe(1.5);
  });
});

