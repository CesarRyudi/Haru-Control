import {
  areProductUnitsCompatible,
  getCompatibleUnitsForProduct,
  convertProductQuantity,
  getParentRecipeBatchFactor,
  convertQuantityBetweenUnits,
  formatProductYieldBadge,
  formatStockYieldEquivalence,
  calculateRecursiveBomCost,
  calculateRecursiveBomWeightGrams,
  CostableProduct,
} from './unit-conversion';

describe('Unit Conversion & Recipe Yield (Massa / Pacotes)', () => {
  const massaEmUnidades = {
    unit: 'un',
    recipeYield: 1600,
    recipeYieldUnit: 'g',
  };

  const massaEmGramas = {
    unit: 'g',
    recipeYield: 1600,
    recipeYieldUnit: 'g',
  };

  const farinhaEmKg = {
    unit: 'kg',
    recipeYield: null,
    recipeYieldUnit: null,
  };

  it('deve permitir usar gramas (ex: 60g) para uma Massa cadastrada em unidades com peso de 1600g', () => {
    expect(areProductUnitsCompatible('g', massaEmUnidades)).toBe(true);
    expect(areProductUnitsCompatible('kg', massaEmUnidades)).toBe(true);
    expect(areProductUnitsCompatible('un', massaEmUnidades)).toBe(true);

    const units = getCompatibleUnitsForProduct(massaEmUnidades).map((u) => u.value);
    expect(units).toContain('g');
    expect(units).toContain('kg');
    expect(units).toContain('un');

    // 60g de uma massa de 1600g = 0.0375 un
    const converted = convertProductQuantity(60, 'g', massaEmUnidades);
    expect(converted).toBe(0.0375);
  });

  it('deve calcular corretamente o fator de batelada quando a Massa está em gramas com rendimento de 1600g', () => {
    expect(getParentRecipeBatchFactor(massaEmGramas)).toBe(1600);
    expect(getParentRecipeBatchFactor(massaEmUnidades)).toBe(1);
    expect(convertProductQuantity(60, 'g', massaEmGramas)).toBe(60);
    expect(convertProductQuantity(1, 'un', massaEmGramas)).toBe(1600);
  });

  it('deve converter compras de Farinha em pacotes de 1kg, 5kg ou 500g para a unidade de estoque', () => {
    expect(convertProductQuantity(1, 'kg', farinhaEmKg)).toBe(1);
    expect(convertProductQuantity(5, 'kg', farinhaEmKg)).toBe(5);
    expect(convertProductQuantity(500, 'g', farinhaEmKg)).toBe(0.5);
    expect(convertProductQuantity(45, 'g', farinhaEmKg)).toBe(0.045);
  });

  it('deve converter quantidades fluidamente entre unidades compatíveis do produto (convertQuantityBetweenUnits)', () => {
    // 1 un da massa de 1600g para g -> 1600
    expect(convertQuantityBetweenUnits(1, 'un', 'g', massaEmUnidades)).toBe(1600);
    // 1600 g da massa para un -> 1
    expect(convertQuantityBetweenUnits(1600, 'g', 'un', massaEmUnidades)).toBe(1);
    // 2 un da massa para g -> 3200
    expect(convertQuantityBetweenUnits(2, 'un', 'g', massaEmUnidades)).toBe(3200);
    // 3200 g da massa para un -> 2
    expect(convertQuantityBetweenUnits(3200, 'g', 'un', massaEmUnidades)).toBe(2);
    // 800 g (meia receita) para un -> 0.5
    expect(convertQuantityBetweenUnits(800, 'g', 'un', massaEmUnidades)).toBe(0.5);
    // 1.6 kg da massa para un -> 1
    expect(convertQuantityBetweenUnits(1.6, 'kg', 'un', massaEmUnidades)).toBe(1);
    // 1 un da massa para kg -> 1.6
    expect(convertQuantityBetweenUnits(1, 'un', 'kg', massaEmUnidades)).toBe(1.6);

    // Produto em kg (Farinha)
    expect(convertQuantityBetweenUnits(1, 'kg', 'g', farinhaEmKg)).toBe(1000);
    expect(convertQuantityBetweenUnits(500, 'g', 'kg', farinhaEmKg)).toBe(0.5);
  });

  it('deve formatar corretamente badges e equivalência de estoque para un->g, kg->g e un->un', () => {
    const massaEmKg = { unit: 'kg', recipeYield: 1600, recipeYieldUnit: 'g' };
    const cookieEmLote = { unit: 'un', recipeYield: 20, recipeYieldUnit: 'un' };

    expect(formatProductYieldBadge(massaEmUnidades)).toBe('1 un = 1600g');
    expect(formatStockYieldEquivalence(1, massaEmUnidades)).toBe('~1600 g');

    // Estoque em kg com rendimento em g: 1.6 kg = 1 receita (e não 0.001!)
    expect(formatProductYieldBadge(massaEmKg)).toBe('1 receita = 1600g');
    expect(formatStockYieldEquivalence(1.6, massaEmKg)).toBe('~1 receita');
    expect(formatStockYieldEquivalence(3.2, massaEmKg)).toBe('~2 receitas');

    // Receita que rende 20 unidades: 20 un = 1 receita (e não 400 un!)
    expect(formatProductYieldBadge(cookieEmLote)).toBe('1 receita = 20un');
    expect(formatStockYieldEquivalence(20, cookieEmLote)).toBe('~1 receita');
    expect(formatStockYieldEquivalence(40, cookieEmLote)).toBe('~2 receitas');
    expect(getParentRecipeBatchFactor(cookieEmLote)).toBe(20);
  });

  it('deve calcular CMV recursivo descendo sub-receitas (Cookie -> Massa sem preço -> Insumos) com proteção a ciclos', () => {
    const farinha: CostableProduct = { id: 'farinha', unit: 'kg', price: 6, recipeItems: [] };
    const manteiga: CostableProduct = { id: 'manteiga', unit: 'kg', price: 40, recipeItems: [] };
    const gotas: CostableProduct = { id: 'gotas', unit: 'kg', price: 80, recipeItems: [] };
    const massa: CostableProduct = {
      id: 'massa',
      unit: 'un',
      price: 0, // Massa fabricada sem preço manual
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      recipeItems: [
        { childId: 'farinha', quantity: 1000, unit: 'g', child: farinha }, // R$ 6,00
        { childId: 'manteiga', quantity: 600, unit: 'g', child: manteiga }, // R$ 24,00
      ],
    }; // Custo da massa = R$ 30,00 por un (1600g)
    const cookie: CostableProduct = {
      id: 'cookie',
      unit: 'un',
      price: 14,
      recipeItems: [
        { childId: 'massa', quantity: 60, unit: 'g', child: massa }, // 60/1600 * 30 = R$ 1,125
        { childId: 'gotas', quantity: 30, unit: 'g', child: gotas }, // 0.03 * 80 = R$ 2,40
      ],
    };

    const map = new Map<string, CostableProduct>([
      ['farinha', farinha],
      ['manteiga', manteiga],
      ['gotas', gotas],
      ['massa', massa],
      ['cookie', cookie],
    ]);

    const res = calculateRecursiveBomCost(cookie, map);
    expect(res.usedRecipe).toBe(true);
    expect(Number(res.unitCost.toFixed(3))).toBe(3.525);
    expect(res.hasZeroPriceIngredients).toBe(false);

    // Proteção contra ciclo A -> B -> A não deve estourar stack
    const cicloA: CostableProduct = { id: 'a', unit: 'un', price: 5, recipeItems: [{ childId: 'b', quantity: 1, unit: 'un' }] };
    const cicloB: CostableProduct = { id: 'b', unit: 'un', price: 5, recipeItems: [{ childId: 'a', quantity: 1, unit: 'un' }] };
    const cycleMap = new Map<string, CostableProduct>([['a', cicloA], ['b', cicloB]]);
    expect(() => calculateRecursiveBomCost(cicloA, cycleMap)).not.toThrow();
    expect(() => calculateRecursiveBomWeightGrams(cicloA, cycleMap)).not.toThrow();
    expect(calculateRecursiveBomWeightGrams(cicloA, cycleMap)).toBe(0);
  });

  test('calculateRecursiveBomWeightGrams soma peso em cadeia de 4 níveis (Matéria-Prima -> Massa/Recheio -> Congelado -> Cookie)', () => {
    const farinha: CostableProduct = { id: 'farinha', unit: 'kg', price: 6.5, recipeItems: [] };
    const manteiga: CostableProduct = { id: 'manteiga', unit: 'kg', price: 48, recipeItems: [] };
    const nutella: CostableProduct = { id: 'nutella', unit: 'kg', price: 62, recipeItems: [] };
    const embalagem: CostableProduct = { id: 'embalagem', unit: 'un', price: 0.75, recipeItems: [] };

    const massaBase: CostableProduct = {
      id: 'massa',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      recipeItems: [
        { childId: 'farinha', quantity: 1000, unit: 'g' },
        { childId: 'manteiga', quantity: 600, unit: 'g' },
      ],
    };

    const recheioCongelado: CostableProduct = {
      id: 'recheio',
      unit: 'un',
      price: 0,
      recipeItems: [{ childId: 'nutella', quantity: 25, unit: 'g' }],
    };

    const cookieCongelado: CostableProduct = {
      id: 'congelado',
      unit: 'un',
      price: 0,
      recipeItems: [
        { childId: 'massa', quantity: 65, unit: 'g' },
        { childId: 'recheio', quantity: 1, unit: 'un' },
      ],
    };

    const cookiePronto: CostableProduct = {
      id: 'cookie',
      unit: 'un',
      price: 18,
      recipeItems: [
        { childId: 'congelado', quantity: 1, unit: 'un' },
        { childId: 'embalagem', quantity: 1, unit: 'un' },
      ],
    };

    const map = new Map<string, CostableProduct>([
      ['farinha', farinha],
      ['manteiga', manteiga],
      ['nutella', nutella],
      ['embalagem', embalagem],
      ['massa', massaBase],
      ['recheio', recheioCongelado],
      ['congelado', cookieCongelado],
      ['cookie', cookiePronto],
    ]);

    expect(calculateRecursiveBomWeightGrams(recheioCongelado, map)).toBe(25);
    expect(calculateRecursiveBomWeightGrams(cookieCongelado, map)).toBe(90);
    expect(calculateRecursiveBomWeightGrams(cookiePronto, map)).toBe(90);
  });
});


