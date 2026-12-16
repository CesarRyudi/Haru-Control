import {
  PrismaClient,
  OrderStatus,
  LedgerOperationType,
  WasteReason,
  Product,
  Customer,
} from '@prisma/client';
import { randomUUID } from 'crypto';

const prisma = new PrismaClient();

// Helpers autocontidos de conversão de unidades e CMV recursivo
// (espelham libs/utils/src/lib/unit-conversion.ts para que o seed rode
// diretamente no container Docker de Dev no Coolify, que copia apenas apps/api/prisma).
const MASS_FACTORS: Record<string, number> = { mg: 0.001, g: 1, kg: 1000, ton: 1000000 };
const VOLUME_FACTORS: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000 };

interface UnitConvertibleProduct {
  unit?: string | null;
  recipeYield?: number | string | { toString(): string } | null;
  recipeYieldUnit?: string | null;
}

interface CostableProduct extends UnitConvertibleProduct {
  id: string;
  price: number;
  recipeItems: Array<{ childId: string; quantity: number; unit: string }>;
}

function normalizeUnit(unit?: string | null): string {
  const raw = (unit || 'un').trim().toLowerCase();
  if (raw === 'l') return 'l';
  if (raw === 'und' || raw === 'unidade' || raw === 'unidades') return 'un';
  return raw;
}

function areUnitsCompatible(a?: string | null, b?: string | null): boolean {
  const na = normalizeUnit(a);
  const nb = normalizeUnit(b);
  if (na === nb) return true;
  if (na in MASS_FACTORS && nb in MASS_FACTORS) return true;
  if (na in VOLUME_FACTORS && nb in VOLUME_FACTORS) return true;
  return false;
}

function convertQuantity(quantity: number, fromUnit: string, toUnit: string): number {
  const nf = normalizeUnit(fromUnit);
  const nt = normalizeUnit(toUnit);
  if (nf === nt) return quantity;
  if (nf in MASS_FACTORS && nt in MASS_FACTORS) {
    return Number(((quantity * MASS_FACTORS[nf]) / MASS_FACTORS[nt]).toFixed(6));
  }
  if (nf in VOLUME_FACTORS && nt in VOLUME_FACTORS) {
    return Number(((quantity * VOLUME_FACTORS[nf]) / VOLUME_FACTORS[nt]).toFixed(6));
  }
  throw new Error(`Unidades incompatíveis no seed: '${fromUnit}' -> '${toUnit}'`);
}

function convertProductQuantity(
  quantity: number,
  fromUnit: string,
  product: UnitConvertibleProduct
): number {
  const stockUnit = normalizeUnit(product.unit);
  const normFrom = normalizeUnit(fromUnit || stockUnit);
  if (areUnitsCompatible(normFrom, stockUnit)) {
    return convertQuantity(quantity, normFrom, stockUnit);
  }
  const yieldVal = Number(product.recipeYield || 0);
  if (yieldVal > 0 && product.recipeYieldUnit) {
    const normYield = normalizeUnit(product.recipeYieldUnit);
    if (areUnitsCompatible(normFrom, normYield)) {
      return Number((convertQuantity(quantity, normFrom, normYield) / yieldVal).toFixed(6));
    }
    if (normFrom === 'un' && areUnitsCompatible(normYield, stockUnit)) {
      return convertQuantity(quantity * yieldVal, normYield, stockUnit);
    }
  }
  return convertQuantity(quantity, normFrom, stockUnit);
}

function getParentRecipeBatchFactor(parentProduct?: UnitConvertibleProduct | null): number {
  if (!parentProduct) return 1;
  const yieldVal = Number(parentProduct.recipeYield || 0);
  if (yieldVal > 0 && parentProduct.recipeYieldUnit) {
    const stockUnit = normalizeUnit(parentProduct.unit);
    const yieldUnit = normalizeUnit(parentProduct.recipeYieldUnit);
    if (areUnitsCompatible(yieldUnit, stockUnit)) {
      const converted = convertQuantity(yieldVal, yieldUnit, stockUnit);
      return converted > 0 ? converted : 1;
    }
  }
  return 1;
}

function calculateRecursiveBomCost(
  product: CostableProduct,
  productsMap: Map<string, CostableProduct>,
  visited: Set<string> = new Set()
): { unitCost: number; batchCost: number } {
  const batchFactor = getParentRecipeBatchFactor(product);
  if (visited.has(product.id) || product.recipeItems.length === 0) {
    return {
      unitCost: product.price,
      batchCost: Number((product.price * batchFactor).toFixed(4)),
    };
  }
  const nextVisited = new Set(visited);
  nextVisited.add(product.id);
  let batchCost = 0;
  for (const item of product.recipeItems) {
    const child = productsMap.get(item.childId);
    if (!child) continue;
    const childCost = calculateRecursiveBomCost(child, productsMap, nextVisited);
    const qtyInStock = convertProductQuantity(item.quantity, item.unit, child);
    batchCost += childCost.unitCost * qtyInStock;
  }
  const unitCost = batchFactor > 0 ? batchCost / batchFactor : batchCost;
  return {
    unitCost: Number(unitCost.toFixed(6)),
    batchCost: Number(batchCost.toFixed(4)),
  };
}

/**
 * Gerador pseudo-aleatório determinístico (Mulberry32) para que o seed
 * produza uma distribuição natural e variada, mas 100% reprodutível em dev.
 */
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = createSeededRandom(20261214);

function randInt(min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min;
}

interface RecipeIngredientSpec {
  childName: string;
  quantity: number;
  unit: string;
}

interface RecipeSpec {
  parentName: string;
  items: RecipeIngredientSpec[];
}

interface ProductSeedSpec {
  name: string;
  unit: string;
  price: number;
  categoryId: string;
  subcategoryId?: string | null;
  isPurchasable: boolean;
  isSellable: boolean;
  recipeYield?: number | null;
  recipeYieldUnit?: string | null;
  description?: string | null;
}

interface LoadedRecipeItem {
  child: Product;
  quantity: number;
  unit: string;
}

async function main() {
  console.log('🍪 [Haru Control] Iniciando povoamento realista da cadeia produtiva de cookies...\n');

  // 1. Limpeza completa respeitando FKs
  console.log('🧹 Limpando dados existentes no banco de desenvolvimento...');
  await prisma.sale.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.ledgerEntry.deleteMany();
  await prisma.recipeItem.deleteMany();
  await prisma.product.deleteMany();
  await prisma.subcategory.deleteMany();
  await prisma.category.deleteMany();
  await prisma.customer.deleteMany();
  console.log('✅ Banco limpo.\n');

  const now = new Date();
  const daysAgo = (days: number, hour = 9, minute = 0): Date => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(hour, minute, 0, 0);
    return d;
  };
  // Data retroativa de abertura do catálogo (anterior aos 30 dias de vendas) para que o
  // BakingSuggestionService contabilize corretamente o histórico de demanda por produto.
  const catalogCreatedAt = daysAgo(35, 8, 0);

  // 2. Categorias e Subcategorias (espelhando toda a operação: Venda -> Freezer -> Batedeira -> Panela -> Despensa)
  console.log('📂 Criando categorias e subcategorias da operação...');

  const catCookies = await prisma.category.create({
    data: {
      name: 'Cookies',
      price: null,
      observation: 'Cookies artesanais assados e prontos para venda.',
    },
  });

  const subCookiesClassicos = await prisma.subcategory.create({
    data: {
      name: 'Clássicos',
      categoryId: catCookies.id,
      price: 14.0,
      observation: 'Receitas tradicionais com massas amanteigadas e chocolates nobres.',
    },
  });

  const subCookiesEspeciais = await prisma.subcategory.create({
    data: {
      name: 'Especiais & Recheados',
      categoryId: catCookies.id,
      price: 17.0,
      observation: 'Cookies com recheios generosos e combinações exclusivas.',
    },
  });

  const subCookiesSazonais = await prisma.subcategory.create({
    data: {
      name: 'Sazonais',
      categoryId: catCookies.id,
      price: 18.0,
      observation: 'Edições limitadas e sabores comemorativos.',
    },
  });

  const catBebidas = await prisma.category.create({
    data: {
      name: 'Bebidas Refrescantes & Chocolates',
      price: null,
      observation: 'Bebidas artesanais não alcoólicas e sem café para acompanhar os cookies.',
    },
  });

  const catBoleadas = await prisma.category.create({
    data: {
      name: 'Massas Boleadas Congeladas',
      price: null,
      observation: 'Bolinhas de massa já porcionadas, recheadas e congeladas no freezer prontas para assar.',
    },
  });

  const subBoleadasClassicas = await prisma.subcategory.create({
    data: {
      name: 'Boleadas Clássicas',
      categoryId: catBoleadas.id,
      observation: 'Porções congeladas dos sabores clássicos.',
    },
  });

  const subBoleadasEspeciais = await prisma.subcategory.create({
    data: {
      name: 'Boleadas Especiais & Recheadas',
      categoryId: catBoleadas.id,
      observation: 'Porções congeladas já recheadas com cremes e brigadeiros.',
    },
  });

  const subBoleadasSazonais = await prisma.subcategory.create({
    data: {
      name: 'Boleadas Sazonais',
      categoryId: catBoleadas.id,
      observation: 'Porções congeladas de sabores sazonais.',
    },
  });

  const catMassasBase = await prisma.category.create({
    data: {
      name: 'Massas Base',
      price: null,
      observation: 'Massas batidas em lote (1 receita = 1600g) usadas no boleamento.',
    },
  });

  const catRecheios = await prisma.category.create({
    data: {
      name: 'Recheios',
      price: null,
      observation: 'Recheios preparados na cozinha e bolinhas congeladas para rechear cookies.',
    },
  });

  const subRecheiosPanela = await prisma.subcategory.create({
    data: {
      name: 'Recheios Artesanais (Panela)',
      categoryId: catRecheios.id,
      observation: 'Brigadeiros e cremes produzidos na cozinha com rendimento por panela.',
    },
  });

  const subRecheiosPorcionados = await prisma.subcategory.create({
    data: {
      name: 'Recheios Porcionados Congelados',
      categoryId: catRecheios.id,
      observation: 'Bolinhas de 25g porcionadas e congeladas prontas para envolver na massa.',
    },
  });

  const catInsumos = await prisma.category.create({
    data: {
      name: 'Insumos & Matérias-Primas',
      price: null,
      observation: 'Ingredientes comprados de fornecedores para produção interna.',
    },
  });

  const subSecos = await prisma.subcategory.create({
    data: { name: 'Farinhas & Secos', categoryId: catInsumos.id },
  });

  const subChocolates = await prisma.subcategory.create({
    data: { name: 'Chocolates & Cacau', categoryId: catInsumos.id },
  });

  const subLaticinios = await prisma.subcategory.create({
    data: { name: 'Laticínios & Ovos', categoryId: catInsumos.id },
  });

  const subPastasDoces = await prisma.subcategory.create({
    data: { name: 'Pastas, Castanhas & Doces', categoryId: catInsumos.id },
  });

  const subAromas = await prisma.subcategory.create({
    data: { name: 'Aromas, Corantes & Condimentos', categoryId: catInsumos.id },
  });

  const catEmbalagens = await prisma.category.create({
    data: {
      name: 'Embalagens',
      price: null,
      observation: 'Caixas kraft, celofanes e tags da marca Haru.',
    },
  });

  console.log('✅ 7 Categorias e 13 Subcategorias criadas.\n');

  // 3. Cadastro de Produtos em todos os níveis da cadeia produtiva
  console.log('📦 Criando produtos (Matérias-Primas -> Recheios & Massas Base -> Massas Boleadas Congeladas -> Cookies & Bebidas)...');

  const allProductSpecs: ProductSeedSpec[] = [
    // =========================================================================
    // NÍVEL 0: MATÉRIAS-PRIMAS & EMBALAGENS (isPurchasable: true)
    // =========================================================================
    // Farinhas & Secos
    { name: 'Farinha de Trigo Especial Tipo 1', unit: 'kg', price: 6.5, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Açúcar Cristal Orgânico', unit: 'kg', price: 5.4, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Açúcar Mascavo Úmido', unit: 'kg', price: 13.5, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Açúcar Refinado', unit: 'kg', price: 5.0, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Amido de Milho', unit: 'kg', price: 12.0, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Bicarbonato de Sódio Puro', unit: 'kg', price: 14.0, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Fermento Químico em Pó', unit: 'kg', price: 28.0, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },
    { name: 'Leite em Pó Ninho Integral', unit: 'kg', price: 46.0, categoryId: catInsumos.id, subcategoryId: subSecos.id, isPurchasable: true, isSellable: false },

    // Chocolates & Cacau
    { name: 'Gotas de Chocolate Belga 54% Callebaut', unit: 'kg', price: 82.0, categoryId: catInsumos.id, subcategoryId: subChocolates.id, isPurchasable: true, isSellable: false },
    { name: 'Gotas de Chocolate ao Leite Belga', unit: 'kg', price: 72.0, categoryId: catInsumos.id, subcategoryId: subChocolates.id, isPurchasable: true, isSellable: false },
    { name: 'Gotas de Chocolate Branco Velvet', unit: 'kg', price: 76.0, categoryId: catInsumos.id, subcategoryId: subChocolates.id, isPurchasable: true, isSellable: false },
    { name: 'Cacau em Pó 100% Alcalino', unit: 'kg', price: 44.0, categoryId: catInsumos.id, subcategoryId: subChocolates.id, isPurchasable: true, isSellable: false },
    { name: 'Cacau em Pó Black Alcalino', unit: 'kg', price: 54.0, categoryId: catInsumos.id, subcategoryId: subChocolates.id, isPurchasable: true, isSellable: false },

    // Laticínios & Ovos
    { name: 'Manteiga Sem Sal Extra', unit: 'kg', price: 48.0, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },
    { name: 'Ovos Caipiras Selecionados', unit: 'un', price: 0.9, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },
    { name: 'Leite Condensado Integral', unit: 'kg', price: 16.5, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },
    { name: 'Creme de Leite UHT 20%', unit: 'kg', price: 18.0, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },
    { name: 'Cream Cheese Philadelphia', unit: 'kg', price: 46.0, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },
    { name: 'Leite Integral Pasteurizado', unit: 'L', price: 5.8, categoryId: catInsumos.id, subcategoryId: subLaticinios.id, isPurchasable: true, isSellable: false },

    // Pastas, Castanhas & Doces
    { name: 'Nutella Original Ferrero', unit: 'kg', price: 62.0, categoryId: catInsumos.id, subcategoryId: subPastasDoces.id, isPurchasable: true, isSellable: false },
    { name: 'Doce de Leite Artesanal', unit: 'kg', price: 38.0, categoryId: catInsumos.id, subcategoryId: subPastasDoces.id, isPurchasable: true, isSellable: false },
    { name: 'Pasta Pura de Pistache', unit: 'kg', price: 165.0, categoryId: catInsumos.id, subcategoryId: subPastasDoces.id, isPurchasable: true, isSellable: false },
    { name: 'Pistache Granulado Torrado', unit: 'kg', price: 185.0, categoryId: catInsumos.id, subcategoryId: subPastasDoces.id, isPurchasable: true, isSellable: false },
    { name: 'Cenoura Fresca Selecionada', unit: 'kg', price: 7.5, categoryId: catInsumos.id, subcategoryId: subPastasDoces.id, isPurchasable: true, isSellable: false },

    // Aromas, Corantes & Condimentos
    { name: 'Extrato Natural de Baunilha', unit: 'L', price: 135.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Flor de Sal de Guérande', unit: 'kg', price: 32.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Sal Refinado', unit: 'kg', price: 4.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Canela em Pó do Ceilão', unit: 'kg', price: 38.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Corante Vermelho em Gel', unit: 'g', price: 0.25, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Xarope Natural de Maçã Verde', unit: 'L', price: 45.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },
    { name: 'Xarope Natural de Frutas Vermelhas', unit: 'L', price: 48.0, categoryId: catInsumos.id, subcategoryId: subAromas.id, isPurchasable: true, isSellable: false },

    // Embalagens
    { name: 'Embalagem Individual Celofane + Tag Haru', unit: 'un', price: 0.75, categoryId: catEmbalagens.id, subcategoryId: null, isPurchasable: true, isSellable: false },
    { name: 'Embalagem Caixa Kraft Haru 4 Cookies', unit: 'un', price: 3.2, categoryId: catEmbalagens.id, subcategoryId: null, isPurchasable: true, isSellable: false },

    // =========================================================================
    // NÍVEL 1A: RECHEIOS (Produzidos na cozinha ou porcionados/congelados)
    // =========================================================================
    {
      name: 'Recheio Brigadeiro Tradicional',
      unit: 'g',
      price: 0,
      recipeYield: 450,
      recipeYieldUnit: 'g',
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPanela.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Brigadeiro cremoso ponto de bico/boleamento (rendimento: 450g por panela).',
    },
    {
      name: 'Recheio Brigadeiro de Leite Ninho',
      unit: 'g',
      price: 0,
      recipeYield: 460,
      recipeYieldUnit: 'g',
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPanela.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Brigadeiro branco de Leite Ninho (rendimento: 460g por panela).',
    },
    {
      name: 'Recheio Brigadeiro de Pistache',
      unit: 'g',
      price: 0,
      recipeYield: 480,
      recipeYieldUnit: 'g',
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPanela.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Brigadeiro gourmet com chocolate branco belga e pasta pura de pistache (rendimento: 480g).',
    },
    {
      name: 'Recheio Creme de Cream Cheese',
      unit: 'g',
      price: 0,
      recipeYield: 400,
      recipeYieldUnit: 'g',
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPanela.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Recheio cremoso de cream cheese com baunilha para Red Velvet (rendimento: 400g).',
    },
    {
      name: 'Bolinha Congelada de Nutella (25g)',
      unit: 'un',
      price: 0,
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPorcionados.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Porção de 25g de Nutella pura boleada e congelada para recheio de cookies.',
    },
    {
      name: 'Bolinha Congelada de Doce de Leite (25g)',
      unit: 'un',
      price: 0,
      categoryId: catRecheios.id,
      subcategoryId: subRecheiosPorcionados.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Porção de 25g de doce de leite artesanal congelada para recheio de cookies.',
    },

    // =========================================================================
    // NÍVEL 1B: MASSAS BASE (Lotes de batedeira — 1 receita = 1600g)
    // =========================================================================
    {
      name: 'Massa Base Tradicional Baunilha',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa amanteigada clássica com açúcar mascavo e extrato de baunilha (1 receita = 1600g).',
    },
    {
      name: 'Massa Base Cacau 100%',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa chocolatuda com cacau 100% alcalino (1 receita = 1600g).',
    },
    {
      name: 'Massa Base Cacau Black',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa escura intensa estilo Oreo com cacau black alcalino (1 receita = 1600g).',
    },
    {
      name: 'Massa Base Red Velvet',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa aveludada Red Velvet com toque de cacau e baunilha (1 receita = 1600g).',
    },
    {
      name: 'Massa Base Canela (Churros)',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa amanteigada aromatizada com canela do Ceilão (1 receita = 1600g).',
    },
    {
      name: 'Massa Base Cenoura',
      unit: 'g',
      price: 0,
      recipeYield: 1600,
      recipeYieldUnit: 'g',
      categoryId: catMassasBase.id,
      subcategoryId: null,
      isPurchasable: false,
      isSellable: false,
      description: 'Massa sazonal de cenoura fresca artesanal (1 receita = 1600g).',
    },

    // =========================================================================
    // NÍVEL 2: MASSAS BOLEADAS CONGELADAS (No freezer, prontas para assar)
    // =========================================================================
    {
      name: 'Massa Boleada Congelada — Clássico Belga 54%',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasClassicas.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 100g (65g massa baunilha + 35g gotas belga 54%).',
    },
    {
      name: 'Massa Boleada Congelada — Double Chocolate Intenso',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasClassicas.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 100g (65g massa cacau + gotas 54% e ao leite).',
    },
    {
      name: 'Massa Boleada Congelada — Triplo Chocolate Belga',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasClassicas.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 105g (65g massa cacau + trio de chocolates belgas).',
    },
    {
      name: 'Massa Boleada Congelada — Churros & Doce de Leite',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasClassicas.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 105g (65g massa canela + 25g doce de leite + 15g choc branco).',
    },
    {
      name: 'Massa Boleada Congelada — Red Velvet Cream Cheese',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasEspeciais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 110g (65g massa red velvet + 25g cream cheese + 20g choc branco).',
    },
    {
      name: 'Massa Boleada Congelada — Nutella & Leite Ninho',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasEspeciais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 120g (65g massa cacau + 25g Nutella + 15g brigadeiro Ninho + 15g choc ao leite).',
    },
    {
      name: 'Massa Boleada Congelada — Doce de Leite & Flor de Sal',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasEspeciais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 110g (65g massa tradicional + 25g doce de leite + 20g choc ao leite).',
    },
    {
      name: 'Massa Boleada Congelada — Pistache Supremo',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasEspeciais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 115g (65g massa tradicional + 25g brigadeiro pistache + 20g choc branco + 5g pistache).',
    },
    {
      name: 'Massa Boleada Congelada — Dark & White Black Cacau',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasEspeciais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 100g (65g massa cacau black + 35g gotas chocolate branco).',
    },
    {
      name: 'Massa Boleada Congelada — Cenoura & Brigadeiro',
      unit: 'un',
      price: 0,
      categoryId: catBoleadas.id,
      subcategoryId: subBoleadasSazonais.id,
      isPurchasable: false,
      isSellable: false,
      description: 'Bolinha crua congelada de 105g (65g massa cenoura + 25g brigadeiro tradicional + 15g choc ao leite).',
    },

    // =========================================================================
    // NÍVEL 3: PRODUTOS VENDÍVEIS — COOKIES PRONTOS & BEBIDAS (isSellable: true)
    // =========================================================================
    {
      name: 'Cookie Clássico Gotas Belga 54%',
      unit: 'un',
      price: 14.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesClassicos.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa tradicional amanteigada com gotas de chocolate belga 54% 🍪',
    },
    {
      name: 'Cookie Double Chocolate Intenso',
      unit: 'un',
      price: 15.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesClassicos.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa de cacau 100% com chocolate ao leite e meio-amargo belga',
    },
    {
      name: 'Cookie Triplo Chocolate Belga',
      unit: 'un',
      price: 16.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesClassicos.id,
      isPurchasable: false,
      isSellable: true,
      description: 'O queridinho: massa de cacau 100% com chocolates ao leite, meio-amargo e branco',
    },
    {
      name: 'Cookie Churros & Doce de Leite',
      unit: 'un',
      price: 15.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesClassicos.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa com canela do Ceilão, recheio cremoso de doce de leite e crosta de açúcar e canela',
    },
    {
      name: 'Cookie Red Velvet com Cream Cheese',
      unit: 'un',
      price: 17.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesEspeciais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa aveludada red velvet com gotas brancas e recheio cremoso de cream cheese',
    },
    {
      name: 'Cookie Nutella & Leite Ninho',
      unit: 'un',
      price: 18.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesEspeciais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa de cacau 100% com recheio duplo de Nutella e brigadeiro de Ninho, finalizado com Leite Ninho',
    },
    {
      name: 'Cookie Doce de Leite & Flor de Sal',
      unit: 'un',
      price: 16.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesEspeciais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa tradicional com recheio generoso de doce de leite artesanal e toque de flor de sal',
    },
    {
      name: 'Cookie Pistache Supremo & Choc Branco',
      unit: 'un',
      price: 21.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesEspeciais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa baunilha com brigadeiro de pistache, chocolate branco nobre e cobertura de pistache torrado',
    },
    {
      name: 'Cookie Dark & White Black Cacau',
      unit: 'un',
      price: 16.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesEspeciais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Cacau black intenso com generosos pedaços de chocolate branco belga',
    },
    {
      name: 'Cookie Sazonal Cenoura & Brigadeiro',
      unit: 'un',
      price: 18.0,
      categoryId: catCookies.id,
      subcategoryId: subCookiesSazonais.id,
      isPurchasable: false,
      isSellable: true,
      description: 'Massa artesanal de cenoura com recheio vulcão de brigadeiro tradicional',
    },

    // Bebidas Artesanais (sem café / sem álcool)
    { name: 'Chocolate Quente Cremoso Belga 250ml', unit: 'un', price: 15.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Leite Gelado Aromatizado com Fava de Baunilha', unit: 'un', price: 10.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Soda Italiana de Maçã Verde 400ml', unit: 'un', price: 14.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Soda Italiana de Frutas Vermelhas 400ml', unit: 'un', price: 14.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Chá Gelado Artesanal de Pêssego & Hibisco 400ml', unit: 'un', price: 12.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Suco de Laranja Integral 300ml', unit: 'un', price: 9.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Água Mineral San Pellegrino com Gás 500ml', unit: 'un', price: 9.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
    { name: 'Água Mineral sem Gás 500ml', unit: 'un', price: 5.0, categoryId: catBebidas.id, subcategoryId: null, isPurchasable: false, isSellable: true },
  ];

  const productsByName = new Map<string, Product>();
  for (const spec of allProductSpecs) {
    const created = await prisma.product.create({
      data: {
        name: spec.name,
        unit: spec.unit,
        price: spec.price,
        categoryId: spec.categoryId,
        subcategoryId: spec.subcategoryId ?? null,
        isPurchasable: spec.isPurchasable,
        isSellable: spec.isSellable,
        recipeYield: spec.recipeYield ?? null,
        recipeYieldUnit: spec.recipeYieldUnit ?? null,
        description: spec.description ?? null,
        createdAt: catalogCreatedAt,
      },
    });
    productsByName.set(spec.name, created);
  }

  const getProduct = (name: string): Product => {
    const found = productsByName.get(name);
    if (!found) {
      throw new Error(`Produto não encontrado no seed: ${name}`);
    }
    return found;
  };

  console.log(`✅ ${productsByName.size} produtos cadastrados em toda a cadeia produtiva.\n`);

  // 4. Fichas Técnicas (BOM) em 4 níveis:
  //    Matérias-Primas -> Recheios & Massas Base -> Massas Boleadas Congeladas -> Cookies Prontos
  console.log('📜 Criando fichas técnicas (BOM multi-nível)...');

  const recipesData: RecipeSpec[] = [
    // --- NÍVEL 1A: RECHEIOS ---
    {
      parentName: 'Recheio Brigadeiro Tradicional',
      items: [
        { childName: 'Leite Condensado Integral', quantity: 395, unit: 'g' },
        { childName: 'Creme de Leite UHT 20%', quantity: 100, unit: 'g' },
        { childName: 'Cacau em Pó 100% Alcalino', quantity: 35, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 20, unit: 'g' },
      ],
    },
    {
      parentName: 'Recheio Brigadeiro de Leite Ninho',
      items: [
        { childName: 'Leite Condensado Integral', quantity: 395, unit: 'g' },
        { childName: 'Creme de Leite UHT 20%', quantity: 100, unit: 'g' },
        { childName: 'Leite em Pó Ninho Integral', quantity: 60, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 15, unit: 'g' },
      ],
    },
    {
      parentName: 'Recheio Brigadeiro de Pistache',
      items: [
        { childName: 'Leite Condensado Integral', quantity: 395, unit: 'g' },
        { childName: 'Creme de Leite UHT 20%', quantity: 100, unit: 'g' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 60, unit: 'g' },
        { childName: 'Pasta Pura de Pistache', quantity: 50, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 15, unit: 'g' },
      ],
    },
    {
      parentName: 'Recheio Creme de Cream Cheese',
      items: [
        { childName: 'Cream Cheese Philadelphia', quantity: 300, unit: 'g' },
        { childName: 'Açúcar Refinado', quantity: 70, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 30, unit: 'g' },
        { childName: 'Extrato Natural de Baunilha', quantity: 5, unit: 'ml' },
      ],
    },
    {
      parentName: 'Bolinha Congelada de Nutella (25g)',
      items: [
        { childName: 'Nutella Original Ferrero', quantity: 25, unit: 'g' },
      ],
    },
    {
      parentName: 'Bolinha Congelada de Doce de Leite (25g)',
      items: [
        { childName: 'Doce de Leite Artesanal', quantity: 25, unit: 'g' },
      ],
    },

    // --- NÍVEL 1B: MASSAS BASE (1 receita = 1600g) ---
    {
      parentName: 'Massa Base Tradicional Baunilha',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 640, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 340, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 240, unit: 'g' },
        { childName: 'Açúcar Cristal Orgânico', quantity: 150, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Extrato Natural de Baunilha', quantity: 12, unit: 'ml' },
        { childName: 'Amido de Milho', quantity: 10, unit: 'g' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 8, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 6, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Base Cacau 100%',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 540, unit: 'g' },
        { childName: 'Cacau em Pó 100% Alcalino', quantity: 110, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 340, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 250, unit: 'g' },
        { childName: 'Açúcar Cristal Orgânico', quantity: 140, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Extrato Natural de Baunilha', quantity: 10, unit: 'ml' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 8, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 6, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Base Cacau Black',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 540, unit: 'g' },
        { childName: 'Cacau em Pó Black Alcalino', quantity: 110, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 340, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 240, unit: 'g' },
        { childName: 'Açúcar Refinado', quantity: 150, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Extrato Natural de Baunilha', quantity: 10, unit: 'ml' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 8, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 6, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Base Red Velvet',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 600, unit: 'g' },
        { childName: 'Cacau em Pó 100% Alcalino', quantity: 35, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 340, unit: 'g' },
        { childName: 'Açúcar Refinado', quantity: 220, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 160, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Corante Vermelho em Gel', quantity: 15, unit: 'g' },
        { childName: 'Extrato Natural de Baunilha', quantity: 12, unit: 'ml' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 8, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 6, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Base Canela (Churros)',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 630, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 340, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 230, unit: 'g' },
        { childName: 'Açúcar Cristal Orgânico', quantity: 160, unit: 'g' },
        { childName: 'Canela em Pó do Ceilão', quantity: 24, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Extrato Natural de Baunilha', quantity: 10, unit: 'ml' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 8, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 6, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Base Cenoura',
      items: [
        { childName: 'Farinha de Trigo Especial Tipo 1', quantity: 560, unit: 'g' },
        { childName: 'Cenoura Fresca Selecionada', quantity: 220, unit: 'g' },
        { childName: 'Manteiga Sem Sal Extra', quantity: 280, unit: 'g' },
        { childName: 'Açúcar Cristal Orgânico', quantity: 220, unit: 'g' },
        { childName: 'Açúcar Mascavo Úmido', quantity: 100, unit: 'g' },
        { childName: 'Ovos Caipiras Selecionados', quantity: 4, unit: 'un' },
        { childName: 'Fermento Químico em Pó', quantity: 12, unit: 'g' },
        { childName: 'Bicarbonato de Sódio Puro', quantity: 6, unit: 'g' },
        { childName: 'Sal Refinado', quantity: 5, unit: 'g' },
      ],
    },

    // --- NÍVEL 2: MASSAS BOLEADAS CONGELADAS (1 un = 1 bolinha crua no freezer) ---
    {
      parentName: 'Massa Boleada Congelada — Clássico Belga 54%',
      items: [
        { childName: 'Massa Base Tradicional Baunilha', quantity: 65, unit: 'g' },
        { childName: 'Gotas de Chocolate Belga 54% Callebaut', quantity: 35, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Double Chocolate Intenso',
      items: [
        { childName: 'Massa Base Cacau 100%', quantity: 65, unit: 'g' },
        { childName: 'Gotas de Chocolate Belga 54% Callebaut', quantity: 20, unit: 'g' },
        { childName: 'Gotas de Chocolate ao Leite Belga', quantity: 15, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Triplo Chocolate Belga',
      items: [
        { childName: 'Massa Base Cacau 100%', quantity: 65, unit: 'g' },
        { childName: 'Gotas de Chocolate Belga 54% Callebaut', quantity: 15, unit: 'g' },
        { childName: 'Gotas de Chocolate ao Leite Belga', quantity: 12, unit: 'g' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 13, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Churros & Doce de Leite',
      items: [
        { childName: 'Massa Base Canela (Churros)', quantity: 65, unit: 'g' },
        { childName: 'Bolinha Congelada de Doce de Leite (25g)', quantity: 1, unit: 'un' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 15, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Red Velvet Cream Cheese',
      items: [
        { childName: 'Massa Base Red Velvet', quantity: 65, unit: 'g' },
        { childName: 'Recheio Creme de Cream Cheese', quantity: 25, unit: 'g' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 20, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Nutella & Leite Ninho',
      items: [
        { childName: 'Massa Base Cacau 100%', quantity: 65, unit: 'g' },
        { childName: 'Bolinha Congelada de Nutella (25g)', quantity: 1, unit: 'un' },
        { childName: 'Recheio Brigadeiro de Leite Ninho', quantity: 15, unit: 'g' },
        { childName: 'Gotas de Chocolate ao Leite Belga', quantity: 15, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Doce de Leite & Flor de Sal',
      items: [
        { childName: 'Massa Base Tradicional Baunilha', quantity: 65, unit: 'g' },
        { childName: 'Bolinha Congelada de Doce de Leite (25g)', quantity: 1, unit: 'un' },
        { childName: 'Gotas de Chocolate ao Leite Belga', quantity: 20, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Pistache Supremo',
      items: [
        { childName: 'Massa Base Tradicional Baunilha', quantity: 65, unit: 'g' },
        { childName: 'Recheio Brigadeiro de Pistache', quantity: 25, unit: 'g' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 20, unit: 'g' },
        { childName: 'Pistache Granulado Torrado', quantity: 5, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Dark & White Black Cacau',
      items: [
        { childName: 'Massa Base Cacau Black', quantity: 65, unit: 'g' },
        { childName: 'Gotas de Chocolate Branco Velvet', quantity: 35, unit: 'g' },
      ],
    },
    {
      parentName: 'Massa Boleada Congelada — Cenoura & Brigadeiro',
      items: [
        { childName: 'Massa Base Cenoura', quantity: 65, unit: 'g' },
        { childName: 'Recheio Brigadeiro Tradicional', quantity: 25, unit: 'g' },
        { childName: 'Gotas de Chocolate ao Leite Belga', quantity: 15, unit: 'g' },
      ],
    },

    // --- NÍVEL 3: COOKIES PRONTOS (Fornada: Bolinha Congelada + Embalagem + Finalização) ---
    {
      parentName: 'Cookie Clássico Gotas Belga 54%',
      items: [
        { childName: 'Massa Boleada Congelada — Clássico Belga 54%', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Double Chocolate Intenso',
      items: [
        { childName: 'Massa Boleada Congelada — Double Chocolate Intenso', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Triplo Chocolate Belga',
      items: [
        { childName: 'Massa Boleada Congelada — Triplo Chocolate Belga', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Churros & Doce de Leite',
      items: [
        { childName: 'Massa Boleada Congelada — Churros & Doce de Leite', quantity: 1, unit: 'un' },
        { childName: 'Açúcar Cristal Orgânico', quantity: 3, unit: 'g' },
        { childName: 'Canela em Pó do Ceilão', quantity: 1, unit: 'g' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Red Velvet com Cream Cheese',
      items: [
        { childName: 'Massa Boleada Congelada — Red Velvet Cream Cheese', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Nutella & Leite Ninho',
      items: [
        { childName: 'Massa Boleada Congelada — Nutella & Leite Ninho', quantity: 1, unit: 'un' },
        { childName: 'Leite em Pó Ninho Integral', quantity: 4, unit: 'g' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Doce de Leite & Flor de Sal',
      items: [
        { childName: 'Massa Boleada Congelada — Doce de Leite & Flor de Sal', quantity: 1, unit: 'un' },
        { childName: 'Flor de Sal de Guérande', quantity: 1, unit: 'g' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Pistache Supremo & Choc Branco',
      items: [
        { childName: 'Massa Boleada Congelada — Pistache Supremo', quantity: 1, unit: 'un' },
        { childName: 'Pistache Granulado Torrado', quantity: 3, unit: 'g' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Dark & White Black Cacau',
      items: [
        { childName: 'Massa Boleada Congelada — Dark & White Black Cacau', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },
    {
      parentName: 'Cookie Sazonal Cenoura & Brigadeiro',
      items: [
        { childName: 'Massa Boleada Congelada — Cenoura & Brigadeiro', quantity: 1, unit: 'un' },
        { childName: 'Embalagem Individual Celofane + Tag Haru', quantity: 1, unit: 'un' },
      ],
    },

    // --- BEBIDAS COM RECEITA ---
    {
      parentName: 'Chocolate Quente Cremoso Belga 250ml',
      items: [
        { childName: 'Leite Integral Pasteurizado', quantity: 220, unit: 'ml' },
        { childName: 'Gotas de Chocolate Belga 54% Callebaut', quantity: 40, unit: 'g' },
        { childName: 'Cacau em Pó 100% Alcalino', quantity: 5, unit: 'g' },
      ],
    },
    {
      parentName: 'Leite Gelado Aromatizado com Fava de Baunilha',
      items: [
        { childName: 'Leite Integral Pasteurizado', quantity: 250, unit: 'ml' },
        { childName: 'Extrato Natural de Baunilha', quantity: 4, unit: 'ml' },
        { childName: 'Açúcar Refinado', quantity: 10, unit: 'g' },
      ],
    },
    {
      parentName: 'Soda Italiana de Maçã Verde 400ml',
      items: [{ childName: 'Xarope Natural de Maçã Verde', quantity: 40, unit: 'ml' }],
    },
    {
      parentName: 'Soda Italiana de Frutas Vermelhas 400ml',
      items: [{ childName: 'Xarope Natural de Frutas Vermelhas', quantity: 40, unit: 'ml' }],
    },
  ];

  const recipeItemsByParentId = new Map<string, LoadedRecipeItem[]>();
  let totalRecipeItems = 0;

  for (const recipe of recipesData) {
    const parent = getProduct(recipe.parentName);
    const loaded: LoadedRecipeItem[] = [];

    for (const item of recipe.items) {
      const child = getProduct(item.childName);
      await prisma.recipeItem.create({
        data: {
          parentId: parent.id,
          childId: child.id,
          quantity: item.quantity,
          unit: item.unit,
        },
      });
      loaded.push({ child, quantity: item.quantity, unit: item.unit });
      totalRecipeItems++;
    }

    recipeItemsByParentId.set(parent.id, loaded);
  }
  console.log(`✅ ${recipesData.length} receitas criadas (${totalRecipeItems} vínculos BOM em 4 níveis).\n`);

  // Validação automática de CMV recursivo no seed (sanity check!)
  const costableMap = new Map<string, CostableProduct>();
  for (const prod of productsByName.values()) {
    const items = recipeItemsByParentId.get(prod.id) || [];
    costableMap.set(prod.id, {
      id: prod.id,
      unit: prod.unit,
      price: Number(prod.price),
      recipeYield: prod.recipeYield ? Number(prod.recipeYield) : null,
      recipeYieldUnit: prod.recipeYieldUnit,
      recipeItems: items.map((it) => ({
        childId: it.child.id,
        quantity: it.quantity,
        unit: it.unit,
      })),
    });
  }

  // 5. Clientes fictícios de condomínio (sem PII real)
  console.log('👥 Criando clientes fictícios de condomínio...');
  const customersData = [
    { name: 'Camila Silveira', phone: '(11) 90001-1001', address: 'Torre A - Apto 142', observation: 'Adora os cookies de Pistache e Red Velvet. Interfonar ao chegar.' },
    { name: 'Lucas Takahashi', phone: '(11) 90001-1002', address: 'Torre B - Apto 53', observation: 'Cliente VIP. Sempre pede fornada da tarde aos finais de semana.' },
    { name: 'Beatriz Lima', phone: '(11) 90001-1003', address: 'Torre C - Cobertura 221', observation: 'Entregar na porta de serviço. Deixar na maçaneta.' },
    { name: 'Rodrigo Mendes', phone: '(11) 90001-1004', address: 'Bloco 1 - Apto 32', observation: 'Prefere receber quentinho para o lanche dos filhos.' },
    { name: 'Juliana Albuquerque', phone: '(11) 90001-1005', address: 'Bloco 2 - Apto 84', observation: 'Fã do Cookie Nutella & Leite Ninho.' },
    { name: 'Felipe Costa', phone: '(11) 90001-1006', address: 'Casa 12 - Alameda dos Ipês', observation: 'Portão preto ao lado da pracinha.' },
    { name: 'Mariana Prado', phone: '(11) 90001-1007', address: 'Torre A - Apto 91', observation: 'Avisar no WhatsApp antes de subir.' },
    { name: 'Gabriel Santana', phone: '(11) 90001-1008', address: 'Torre B - Apto 114', observation: 'Sempre pede Double Chocolate e Triplo Chocolate.' },
    { name: 'Fernanda Rocha', phone: '(11) 90001-1009', address: 'Bloco 3 - Apto 12', observation: 'Pede quase todos os domingos para a família.' },
    { name: 'Bruno Henrique', phone: '(11) 90001-1010', address: 'Torre C - Apto 74', observation: 'Deixar na portaria caso não atenda o interfone.' },
    { name: 'Larissa Martins', phone: '(11) 90001-1011', address: 'Casa 08 - Alameda das Acácias', observation: 'Casa com jardim na frente.' },
    { name: 'Thiago Oliveira', phone: '(11) 90001-1012', address: 'Torre A - Apto 33', observation: 'Costuma retirar direto na cozinha (sem taxa).' },
    { name: 'Patricia Souza', phone: '(11) 90001-1013', address: 'Bloco 2 - Apto 101', observation: 'Gosta de caixa kraft para presente.' },
    { name: 'Rafael Guimarães', phone: '(11) 90001-1014', address: 'Torre B - Apto 182', observation: 'Adora Doce de Leite com Flor de Sal.' },
    { name: 'Aline Nogueira', phone: '(11) 90001-1015', address: 'Torre C - Apto 15', observation: 'Pede cookies com soda italiana no fim da tarde.' },
    { name: 'Diego Ferreira', phone: '(11) 90001-1016', address: 'Casa 25 - Alameda dos Manacás', observation: 'Casa de esquina.' },
    { name: 'Isabela Carvalho', phone: '(11) 90001-1017', address: 'Bloco 1 - Apto 71', observation: 'Sempre pede combo de 4 cookies variados.' },
    { name: 'Marcelo Dias', phone: '(11) 90001-1018', address: 'Torre A - Apto 164', observation: 'Paga via Pix na confirmação do pedido.' },
    { name: 'Renata Campos', phone: '(11) 90001-1019', address: 'Torre B - Apto 62', observation: 'Adora chocolate quente cremoso nos dias frios.' },
    { name: 'Vinicius Castro', phone: '(11) 90001-1020', address: 'Bloco 3 - Apto 43', observation: 'Desce para buscar no hall do bloco.' },
    { name: 'Carolina Rezende', phone: '(11) 90001-1021', address: 'Torre C - Apto 111', observation: 'Cliente recorrente de sexta à noite.' },
    { name: 'Leandro Pires', phone: '(11) 90001-1022', address: 'Casa 04 - Alameda Central', observation: 'Compra para os netos aos sábados.' },
    { name: 'Vanessa Toledo', phone: '(11) 90001-1023', address: 'Torre A - Apto 52', observation: 'Sempre pede Clássico Belga e Triplo Chocolate.' },
    { name: 'Eduardo Moreira', phone: '(11) 90001-1024', address: 'Bloco 2 - Apto 64', observation: 'Pede 2 cookies e 1 soda no fim do expediente.' },
    { name: 'Thais Peixoto', phone: '(11) 90001-1025', address: 'Torre B - Apto 133', observation: 'Costuma pedir à noite após as 19h.' },
  ];

  const createdCustomers: Customer[] = [];
  for (const c of customersData) {
    createdCustomers.push(
      await prisma.customer.create({ data: { ...c, createdAt: catalogCreatedAt } })
    );
  }
  console.log(`✅ ${createdCustomers.length} clientes criados.\n`);

  // Helpers de ledger em lote (acumula em memória e faz createMany no final para máxima velocidade!)
  const ledgerBuffer: Array<{
    productId: string;
    quantity: number;
    type: LedgerOperationType;
    wasteReason?: WasteReason | null;
    notes?: string | null;
    orderId?: string | null;
    batchId?: string | null;
    createdAt: Date;
  }> = [];

  const runningStock = new Map<string, number>();

  const pushLedger = (entry: {
    productId: string;
    quantity: number;
    type: LedgerOperationType;
    wasteReason?: WasteReason | null;
    notes?: string | null;
    orderId?: string | null;
    batchId?: string | null;
    createdAt: Date;
  }) => {
    const roundedQty = Number(entry.quantity.toFixed(6));
    ledgerBuffer.push({ ...entry, quantity: roundedQty });
    runningStock.set(
      entry.productId,
      Number(((runningStock.get(entry.productId) || 0) + roundedQty).toFixed(6))
    );
  };

  /**
   * Simula exatamente o StockService.addStock para um produto com receita:
   * - Gera um batchId único
   * - Debita TODOS os ingredientes da receita com conversão exata (MANUFACTURING_CONSUMPTION)
   * - Credita a produção do produto pai (MANUFACTURING_PRODUCTION)
   */
  const recordProduction = (
    productName: string,
    quantityInStockUnit: number,
    createdAt: Date,
    notes?: string
  ) => {
    const product = getProduct(productName);
    const recipeItems = recipeItemsByParentId.get(product.id) || [];
    if (quantityInStockUnit <= 0) return;

    if (recipeItems.length === 0) {
      pushLedger({
        productId: product.id,
        quantity: quantityInStockUnit,
        type: LedgerOperationType.STOCK_IN,
        notes: notes || `Entrada de ${quantityInStockUnit} ${product.unit}`,
        createdAt,
      });
      return;
    }

    const batchId = randomUUID();
    const batchFactor = getParentRecipeBatchFactor(product);

    for (const item of recipeItems) {
      const singleConverted = convertProductQuantity(item.quantity, item.unit, item.child);
      const consumed = Number(((singleConverted / batchFactor) * quantityInStockUnit).toFixed(6));

      pushLedger({
        productId: item.child.id,
        quantity: -consumed,
        type: LedgerOperationType.MANUFACTURING_CONSUMPTION,
        batchId,
        notes: notes
          ? `Consumo para ${quantityInStockUnit} ${product.unit} de ${product.name}: ${notes}`
          : `Consumo para produção de ${quantityInStockUnit} ${product.unit} de ${product.name}`,
        createdAt,
      });
    }

    pushLedger({
      productId: product.id,
      quantity: quantityInStockUnit,
      type: LedgerOperationType.MANUFACTURING_PRODUCTION,
      batchId,
      notes: notes || `Produção de ${quantityInStockUnit} ${product.unit}`,
      createdAt,
    });
  };

  // 6. Planejamento dos pedidos concluídos dos últimos 30 dias (antes das fornadas para calibrar o estoque real!)
  console.log('📊 Gerando histórico de pedidos dos últimos 30 dias e calibrando cadeia produtiva...');

  const cookieCatalog: Array<{
    cookieName: string;
    boleadaName: string;
    weight: number; // popularidade relativa nas vendas
    targetReadyStockToday: number; // quantos cookies prontos ficam no balcão hoje (antes das reservas ativas)
    targetFrozenStockToday: number; // quantas bolinhas congeladas ficam no freezer hoje
  }> = [
    {
      cookieName: 'Cookie Clássico Gotas Belga 54%',
      boleadaName: 'Massa Boleada Congelada — Clássico Belga 54%',
      weight: 22,
      targetReadyStockToday: 11, // 5 ativos em pedidos -> sobra ~6 prontos
      targetFrozenStockToday: 26,
    },
    {
      cookieName: 'Cookie Nutella & Leite Ninho',
      boleadaName: 'Massa Boleada Congelada — Nutella & Leite Ninho',
      weight: 18,
      targetReadyStockToday: 6, // 2 ativos em pedidos -> sobra ~4 prontos
      targetFrozenStockToday: 22,
    },
    {
      cookieName: 'Cookie Pistache Supremo & Choc Branco',
      boleadaName: 'Massa Boleada Congelada — Pistache Supremo',
      weight: 14,
      targetReadyStockToday: 5, // 3 ativos em pedidos -> sobra ~2 prontos
      targetFrozenStockToday: 4, // intencionalmente baixo no freezer para aparecer na Sugestão de Fornada!
    },
    {
      cookieName: 'Cookie Red Velvet com Cream Cheese',
      boleadaName: 'Massa Boleada Congelada — Red Velvet Cream Cheese',
      weight: 12,
      targetReadyStockToday: 7, // 3 ativos em pedidos -> sobra ~4 prontos
      targetFrozenStockToday: 18,
    },
    {
      cookieName: 'Cookie Double Chocolate Intenso',
      boleadaName: 'Massa Boleada Congelada — Double Chocolate Intenso',
      weight: 10,
      targetReadyStockToday: 7, // 2 ativos em pedidos -> sobra ~5 prontos
      targetFrozenStockToday: 16,
    },
    {
      cookieName: 'Cookie Triplo Chocolate Belga',
      boleadaName: 'Massa Boleada Congelada — Triplo Chocolate Belga',
      weight: 10,
      targetReadyStockToday: 6, // 2 ativos em pedidos -> sobra ~4 prontos
      targetFrozenStockToday: 15,
    },
    {
      cookieName: 'Cookie Doce de Leite & Flor de Sal',
      boleadaName: 'Massa Boleada Congelada — Doce de Leite & Flor de Sal',
      weight: 9,
      targetReadyStockToday: 7, // 2 ativos em pedidos -> sobra ~5 prontos
      targetFrozenStockToday: 14,
    },
    {
      cookieName: 'Cookie Churros & Doce de Leite',
      boleadaName: 'Massa Boleada Congelada — Churros & Doce de Leite',
      weight: 8,
      targetReadyStockToday: 5, // 2 ativos em pedidos -> sobra ~3 prontos
      targetFrozenStockToday: 12,
    },
    {
      cookieName: 'Cookie Dark & White Black Cacau',
      boleadaName: 'Massa Boleada Congelada — Dark & White Black Cacau',
      weight: 7,
      targetReadyStockToday: 1, // 1 em rascunho -> balcão zerado (0), mas freezer abastecido!
      targetFrozenStockToday: 16,
    },
    {
      cookieName: 'Cookie Sazonal Cenoura & Brigadeiro',
      boleadaName: 'Massa Boleada Congelada — Cenoura & Brigadeiro',
      weight: 6,
      targetReadyStockToday: 2, // 2 em READY -> balcão zerado (0) para testar sugestão/divulgação!
      targetFrozenStockToday: 10,
    },
  ];

  const beverageNames = [
    'Chocolate Quente Cremoso Belga 250ml',
    'Leite Gelado Aromatizado com Fava de Baunilha',
    'Soda Italiana de Maçã Verde 400ml',
    'Soda Italiana de Frutas Vermelhas 400ml',
    'Chá Gelado Artesanal de Pêssego & Hibisco 400ml',
    'Suco de Laranja Integral 300ml',
    'Água Mineral San Pellegrino com Gás 500ml',
    'Água Mineral sem Gás 500ml',
  ];

  const totalCookieWeight = cookieCatalog.reduce((acc, c) => acc + c.weight, 0);
  const pickWeightedCookie = (): Product => {
    let cursor = rand() * totalCookieWeight;
    for (const entry of cookieCatalog) {
      cursor -= entry.weight;
      if (cursor <= 0) {
        return getProduct(entry.cookieName);
      }
    }
    return getProduct(cookieCatalog[0].cookieName);
  };

  interface PlannedOrder {
    customer: Customer;
    orderDate: Date;
    completedDate: Date;
    deliveryFee: number;
    items: Array<{ product: Product; quantity: number }>;
  }

  const plannedOrders: PlannedOrder[] = [];
  const totalSoldByProductName = new Map<string, number>();

  for (let dayOffset = 30; dayOffset >= 1; dayOffset--) {
    const baseDate = daysAgo(dayOffset, 12, 0);
    const dayOfWeek = baseDate.getDay(); // 0: Dom ... 6: Sáb
    // Loja fechada ou movimento reduzido na segunda; pico de quinta a domingo
    const isPeakDay = dayOfWeek === 4 || dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0;
    const ordersCountForDay = isPeakDay ? randInt(5, 8) : randInt(2, 4);

    for (let o = 0; o < ordersCountForDay; o++) {
      const isNight = rand() > 0.45;
      const hour = isNight ? randInt(18, 20) : randInt(14, 17);
      const minute = randInt(0, 59);

      const orderDate = new Date(baseDate);
      orderDate.setHours(hour, minute, randInt(0, 59), 0);
      const completedDate = new Date(orderDate.getTime() + randInt(22, 45) * 60000);

      const customer = createdCustomers[randInt(0, createdCustomers.length - 1)];
      const numCookies = randInt(1, 3);
      const includeDrink = rand() < 0.42;

      const selectedItems: Array<{ product: Product; quantity: number }> = [];
      const usedIds = new Set<string>();

      for (let i = 0; i < numCookies; i++) {
        const prod = pickWeightedCookie();
        if (!usedIds.has(prod.id)) {
          usedIds.add(prod.id);
          const qty = rand() < 0.35 ? 2 : 1;
          selectedItems.push({ product: prod, quantity: qty });
          totalSoldByProductName.set(
            prod.name,
            (totalSoldByProductName.get(prod.name) || 0) + qty
          );
        }
      }

      if (includeDrink) {
        const drinkName = beverageNames[randInt(0, beverageNames.length - 1)];
        const drinkProd = getProduct(drinkName);
        if (!usedIds.has(drinkProd.id)) {
          usedIds.add(drinkProd.id);
          selectedItems.push({ product: drinkProd, quantity: 1 });
          totalSoldByProductName.set(
            drinkProd.name,
            (totalSoldByProductName.get(drinkProd.name) || 0) + 1
          );
        }
      }

      const deliveryOptions = [0, 2.0, 2.0, 2.0, 5.0];
      const deliveryFee = deliveryOptions[randInt(0, deliveryOptions.length - 1)];

      plannedOrders.push({
        customer,
        orderDate,
        completedDate,
        deliveryFee,
        items: selectedItems,
      });
    }
  }

  // 7. Descartes planejados (WASTE) ao longo do mês para enriquecer Insights de Perdas
  const plannedWastes: Array<{
    productName: string;
    quantity: number;
    reason: WasteReason;
    notes: string;
    date: Date;
  }> = [
    {
      productName: 'Cookie Clássico Gotas Belga 54%',
      quantity: 2,
      reason: WasteReason.BAKING_FAILURE,
      notes: 'Passaram 3 min do ponto no forno na fornada da tarde',
      date: daysAgo(12, 16, 10),
    },
    {
      productName: 'Cookie Red Velvet com Cream Cheese',
      quantity: 1,
      reason: WasteReason.BAKING_FAILURE,
      notes: 'Vazou recheio durante o assamento',
      date: daysAgo(5, 10, 40),
    },
    {
      productName: 'Cookie Pistache Supremo & Choc Branco',
      quantity: 2,
      reason: WasteReason.TASTING,
      notes: 'Degustação para fotos do cardápio e controle de qualidade',
      date: daysAgo(9, 15, 0),
    },
    {
      productName: 'Cookie Nutella & Leite Ninho',
      quantity: 2,
      reason: WasteReason.TASTING,
      notes: 'Teste de ponto do novo lote de brigadeiro de Ninho',
      date: daysAgo(3, 14, 30),
    },
    {
      productName: 'Cookie Double Chocolate Intenso',
      quantity: 2,
      reason: WasteReason.DAMAGE,
      notes: 'Quebraram ao embalar ainda muito quentes',
      date: daysAgo(7, 17, 20),
    },
    {
      productName: 'Cookie Churros & Doce de Leite',
      quantity: 2,
      reason: WasteReason.EXPIRED,
      notes: 'Sobras de balcão fora da janela ideal de frescor (48h)',
      date: daysAgo(4, 21, 15),
    },
    {
      productName: 'Recheio Creme de Cream Cheese',
      quantity: 150,
      reason: WasteReason.EXPIRED,
      notes: 'Sobra de cream cheese fora do prazo de refrigeração',
      date: daysAgo(6, 19, 0),
    },
    {
      productName: 'Massa Boleada Congelada — Doce de Leite & Flor de Sal',
      quantity: 2,
      reason: WasteReason.DAMAGE,
      notes: 'Bolinhas amassadas na reorganização do freezer',
      date: daysAgo(2, 11, 20),
    },
  ];

  const totalWasteByProductName = new Map<string, number>();
  for (const w of plannedWastes) {
    totalWasteByProductName.set(
      w.productName,
      (totalWasteByProductName.get(w.productName) || 0) + w.quantity
    );
  }

  // 8. Cálculo exato da produção necessária em cada nível da cadeia (de cima para baixo -> executando de baixo para cima!)
  //    Cookies Prontos -> Massas Boleadas Congeladas -> Massas Base & Recheios -> Matérias-Primas
  const totalCookiesToBake = new Map<string, number>();
  const totalBoleadasToProduce = new Map<string, number>();

  for (const entry of cookieCatalog) {
    const sold = totalSoldByProductName.get(entry.cookieName) || 0;
    const wastedCookie = totalWasteByProductName.get(entry.cookieName) || 0;
    const wastedBoleada = totalWasteByProductName.get(entry.boleadaName) || 0;

    const cookiesNeeded = sold + wastedCookie + entry.targetReadyStockToday;
    const boleadasNeeded = cookiesNeeded + wastedBoleada + entry.targetFrozenStockToday;

    totalCookiesToBake.set(entry.cookieName, cookiesNeeded);
    totalBoleadasToProduce.set(entry.boleadaName, boleadasNeeded);
  }

  // Calcula quanto de cada Massa Base e Recheio será consumido pelas Massas Boleadas Congeladas
  const requiredIntermediateByName = new Map<string, number>();
  for (const [boleadaName, boleadaQty] of totalBoleadasToProduce.entries()) {
    const boleadaProd = getProduct(boleadaName);
    const items = recipeItemsByParentId.get(boleadaProd.id) || [];
    for (const item of items) {
      if (!item.child.isPurchasable) {
        const consumed = convertProductQuantity(item.quantity, item.unit, item.child) * boleadaQty;
        requiredIntermediateByName.set(
          item.child.name,
          (requiredIntermediateByName.get(item.child.name) || 0) + consumed
        );
      }
    }
  }

  // Estoque alvo hoje para Massas Base (g) e Recheios (g ou un)
  const intermediateTargetsToday: Record<string, { unitBatch: number; extraStockToday: number }> = {
    'Massa Base Tradicional Baunilha': { unitBatch: 1600, extraStockToday: 1600 }, // ~1 receita pronta na geladeira
    'Massa Base Cacau 100%': { unitBatch: 1600, extraStockToday: 1200 },
    'Massa Base Cacau Black': { unitBatch: 1600, extraStockToday: 800 },
    'Massa Base Red Velvet': { unitBatch: 1600, extraStockToday: 950 },
    'Massa Base Canela (Churros)': { unitBatch: 1600, extraStockToday: 650 },
    'Massa Base Cenoura': { unitBatch: 1600, extraStockToday: 200 }, // quase acabando (boa p/ testar produção!)
    'Recheio Brigadeiro Tradicional': { unitBatch: 450, extraStockToday: 450 },
    'Recheio Brigadeiro de Leite Ninho': { unitBatch: 460, extraStockToday: 350 },
    'Recheio Brigadeiro de Pistache': { unitBatch: 480, extraStockToday: 240 },
    'Recheio Creme de Cream Cheese': { unitBatch: 400, extraStockToday: 300 },
    'Bolinha Congelada de Nutella (25g)': { unitBatch: 20, extraStockToday: 18 },
    'Bolinha Congelada de Doce de Leite (25g)': { unitBatch: 20, extraStockToday: 24 },
  };

  // Quantidade total de produção (em múltiplos realistas de batelada) para cada Massa Base e Recheio
  const totalIntermediateToProduce = new Map<string, number>();
  for (const [name, cfg] of Object.entries(intermediateTargetsToday)) {
    const consumed = requiredIntermediateByName.get(name) || 0;
    const wasted = totalWasteByProductName.get(name) || 0;
    const rawTarget = consumed + wasted + cfg.extraStockToday;
    // Arredonda para cima em meias-receitas (para g) ou bandejas de 10 (para un)
    const step = cfg.unitBatch >= 400 ? cfg.unitBatch / 2 : 10;
    const plannedTotal = Math.max(cfg.unitBatch, Math.ceil(rawTarget / step) * step);
    totalIntermediateToProduce.set(name, plannedTotal);
  }

  // 9. Execução cronológica do Ledger:
  //    Etapa A: Compras iniciais + reposições de matérias-primas e embalagens (STOCK_IN)
  console.log('🛒 Registrando compras de matérias-primas, embalagens e bebidas no ledger...');

  const rawMaterialStockSchedule: Array<{
    name: string;
    initialQty: number;
    weeklyReplenishQty: number;
  }> = [
    { name: 'Farinha de Trigo Especial Tipo 1', initialQty: 25, weeklyReplenishQty: 10 },
    { name: 'Manteiga Sem Sal Extra', initialQty: 14, weeklyReplenishQty: 6 },
    { name: 'Açúcar Mascavo Úmido', initialQty: 10, weeklyReplenishQty: 5 },
    { name: 'Açúcar Cristal Orgânico', initialQty: 10, weeklyReplenishQty: 4 },
    { name: 'Açúcar Refinado', initialQty: 6, weeklyReplenishQty: 2 },
    { name: 'Amido de Milho', initialQty: 2, weeklyReplenishQty: 0.5 },
    { name: 'Bicarbonato de Sódio Puro', initialQty: 2, weeklyReplenishQty: 0.5 },
    { name: 'Fermento Químico em Pó', initialQty: 1.5, weeklyReplenishQty: 0.5 },
    { name: 'Leite em Pó Ninho Integral', initialQty: 4, weeklyReplenishQty: 2 },
    { name: 'Gotas de Chocolate Belga 54% Callebaut', initialQty: 12, weeklyReplenishQty: 5 },
    { name: 'Gotas de Chocolate ao Leite Belga', initialQty: 10, weeklyReplenishQty: 4 },
    { name: 'Gotas de Chocolate Branco Velvet', initialQty: 10, weeklyReplenishQty: 4 },
    { name: 'Cacau em Pó 100% Alcalino', initialQty: 5, weeklyReplenishQty: 2 },
    { name: 'Cacau em Pó Black Alcalino', initialQty: 3, weeklyReplenishQty: 1 },
    { name: 'Ovos Caipiras Selecionados', initialQty: 180, weeklyReplenishQty: 60 },
    { name: 'Leite Condensado Integral', initialQty: 12, weeklyReplenishQty: 6 },
    { name: 'Creme de Leite UHT 20%', initialQty: 6, weeklyReplenishQty: 2 },
    { name: 'Cream Cheese Philadelphia', initialQty: 5, weeklyReplenishQty: 2 },
    { name: 'Leite Integral Pasteurizado', initialQty: 24, weeklyReplenishQty: 12 },
    { name: 'Nutella Original Ferrero', initialQty: 6, weeklyReplenishQty: 3 },
    { name: 'Doce de Leite Artesanal', initialQty: 6, weeklyReplenishQty: 3 },
    { name: 'Pasta Pura de Pistache', initialQty: 1.2, weeklyReplenishQty: 0.4 },
    { name: 'Pistache Granulado Torrado', initialQty: 1.0, weeklyReplenishQty: 0.3 },
    { name: 'Cenoura Fresca Selecionada', initialQty: 4, weeklyReplenishQty: 1.5 },
    { name: 'Extrato Natural de Baunilha', initialQty: 2, weeklyReplenishQty: 0.5 },
    { name: 'Flor de Sal de Guérande', initialQty: 1, weeklyReplenishQty: 0 },
    { name: 'Sal Refinado', initialQty: 2, weeklyReplenishQty: 0 },
    { name: 'Canela em Pó do Ceilão', initialQty: 1.5, weeklyReplenishQty: 0 },
    { name: 'Corante Vermelho em Gel', initialQty: 300, weeklyReplenishQty: 100 },
    { name: 'Xarope Natural de Maçã Verde', initialQty: 4, weeklyReplenishQty: 1 },
    { name: 'Xarope Natural de Frutas Vermelhas', initialQty: 4, weeklyReplenishQty: 1 },
    { name: 'Embalagem Individual Celofane + Tag Haru', initialQty: 400, weeklyReplenishQty: 200 },
    { name: 'Embalagem Caixa Kraft Haru 4 Cookies', initialQty: 120, weeklyReplenishQty: 40 },
  ];

  const purchaseDays = [21, 14, 7, 2];
  for (const item of rawMaterialStockSchedule) {
    const prod = getProduct(item.name);
    pushLedger({
      productId: prod.id,
      quantity: item.initialQty,
      type: LedgerOperationType.STOCK_IN,
      notes: 'Estoque inicial de abertura de ciclo (fornecedor)',
      createdAt: daysAgo(32, 8, 30),
    });

    if (item.weeklyReplenishQty > 0) {
      for (const d of purchaseDays) {
        pushLedger({
          productId: prod.id,
          quantity: item.weeklyReplenishQty,
          type: LedgerOperationType.STOCK_IN,
          notes: 'Reposição semanal de compras',
          createdAt: daysAgo(d, 8, 45),
        });
      }
    }
  }

  // Bebidas prontas (sem receita) entram via compra direta; bebidas com receita são produzidas sob demanda
  const readyDrinksStock: Array<{ name: string; qty: number }> = [
    { name: 'Chá Gelado Artesanal de Pêssego & Hibisco 400ml', qty: 45 },
    { name: 'Suco de Laranja Integral 300ml', qty: 50 },
    { name: 'Água Mineral San Pellegrino com Gás 500ml', qty: 60 },
    { name: 'Água Mineral sem Gás 500ml', qty: 70 },
  ];
  for (const d of readyDrinksStock) {
    const prod = getProduct(d.name);
    pushLedger({
      productId: prod.id,
      quantity: d.qty,
      type: LedgerOperationType.STOCK_IN,
      notes: 'Compra de bebidas prontas',
      createdAt: daysAgo(31, 9, 0),
    });
  }

  // Bebidas com receita (Chocolate Quente, Leite Baunilha, Sodas) produzidas em lotes ao longo do mês
  const craftedDrinks = [
    'Chocolate Quente Cremoso Belga 250ml',
    'Leite Gelado Aromatizado com Fava de Baunilha',
    'Soda Italiana de Maçã Verde 400ml',
    'Soda Italiana de Frutas Vermelhas 400ml',
  ];
  for (const drinkName of craftedDrinks) {
    const sold = totalSoldByProductName.get(drinkName) || 0;
    const totalToMake = sold + 10; // deixa ~8-10 de margem
    const waves = [28, 21, 14, 7, 1];
    let remaining = totalToMake;
    waves.forEach((day, idx) => {
      const qty =
        idx === waves.length - 1
          ? remaining
          : Math.max(1, Math.round(totalToMake / waves.length));
      remaining -= qty;
      if (qty > 0) {
        recordProduction(drinkName, qty, daysAgo(day, 13, 30), 'Preparo de bebidas do balcão');
      }
    });
  }

  // Etapa B: Produção de Recheios e Massas Base em ondas semanais/bi-semanais
  console.log('🥣 Registrando produção de Recheios e Massas Base (com baixa automática de matérias-primas)...');
  const prepWaves = [30, 24, 18, 12, 6, 1];

  for (const [name, totalQty] of totalIntermediateToProduce.entries()) {
    const cfg = intermediateTargetsToday[name];
    const step = cfg.unitBatch >= 400 ? cfg.unitBatch / 2 : 10;
    let remaining = totalQty;

    prepWaves.forEach((day, idx) => {
      let batchQty: number;
      if (idx === prepWaves.length - 1) {
        batchQty = remaining;
      } else {
        const ideal = totalQty / prepWaves.length;
        batchQty = Math.min(remaining, Math.max(step, Math.round(ideal / step) * step));
      }
      remaining = Number((remaining - batchQty).toFixed(4));
      if (batchQty > 0) {
        const isFilling = name.startsWith('Recheio') || name.startsWith('Bolinha');
        recordProduction(
          name,
          batchQty,
          daysAgo(day, isFilling ? 9 : 10, 15),
          isFilling ? 'Pré-preparo de recheios' : 'Batimento de massa base na batedeira'
        );
      }
    });
  }

  // Etapa C: Sessões de Boleamento & Congelamento (Massas Boleadas Congeladas)
  console.log('❄️  Registrando sessões de boleamento e congelamento (Massas Base + Recheios -> Freezer)...');
  const rollingWaves = [29, 25, 21, 17, 13, 9, 5, 1];

  for (const entry of cookieCatalog) {
    const totalBoleadas = totalBoleadasToProduce.get(entry.boleadaName) || 0;
    let remaining = totalBoleadas;

    rollingWaves.forEach((day, idx) => {
      const qty =
        idx === rollingWaves.length - 1
          ? remaining
          : Math.min(remaining, Math.max(4, Math.round(totalBoleadas / rollingWaves.length)));
      remaining -= qty;
      if (qty > 0) {
        recordProduction(
          entry.boleadaName,
          qty,
          daysAgo(day, 14, 0),
          'Sessão de boleamento e congelamento'
        );
      }
    });
  }

  // Etapa D: Fornadas de Cookies Prontos (Freezer -> Forno + Embalagem)
  console.log('🔥 Registrando fornadas de cookies prontos (Massas Boleadas Congeladas -> Cookies)...');
  const bakingWaves = [28, 25, 22, 19, 16, 13, 10, 7, 4, 2, 0];

  for (const entry of cookieCatalog) {
    const totalBake = totalCookiesToBake.get(entry.cookieName) || 0;
    let remaining = totalBake;

    bakingWaves.forEach((day, idx) => {
      const qty =
        idx === bakingWaves.length - 1
          ? remaining
          : Math.min(remaining, Math.max(1, Math.round(totalBake / bakingWaves.length)));
      remaining -= qty;
      if (qty > 0) {
        recordProduction(
          entry.cookieName,
          qty,
          daysAgo(day, day === 0 ? 8 : 9, 30),
          day === 0 ? 'Fornada da manhã de hoje' : 'Fornada diária'
        );
      }
    });
  }

  // Etapa E: Descartes / Perdas (WASTE)
  console.log('🗑️  Registrando descartes e perdas operacionais (WASTE)...');
  for (const waste of plannedWastes) {
    const prod = getProduct(waste.productName);
    pushLedger({
      productId: prod.id,
      quantity: -waste.quantity,
      type: LedgerOperationType.WASTE,
      wasteReason: waste.reason,
      notes: waste.notes,
      createdAt: waste.date,
    });
  }

  // Etapa F: Persistência dos Pedidos Concluídos, Vendas (Sale) e baixas SALE no Ledger
  for (const po of plannedOrders) {
    const totalPrice = po.items.reduce(
      (acc, it) => acc + it.quantity * Number(it.product.price),
      0
    );

    const order = await prisma.order.create({
      data: {
        customerId: po.customer.id,
        status: OrderStatus.COMPLETED,
        totalPrice,
        deliveryFee: po.deliveryFee,
        address: po.customer.address || 'Retirada no Balcão',
        notify: false,
        createdAt: po.orderDate,
        updatedAt: po.completedDate,
        acknowledgedAt: po.orderDate,
        completedAt: po.completedDate,
        items: {
          create: po.items.map((it) => ({
            productId: it.product.id,
            quantity: it.quantity,
            unitPrice: it.product.price,
          })),
        },
      },
    });

    await prisma.sale.create({
      data: {
        orderId: order.id,
        createdAt: po.completedDate,
      },
    });

    for (const it of po.items) {
      pushLedger({
        productId: it.product.id,
        quantity: -it.quantity,
        type: LedgerOperationType.SALE,
        orderId: order.id,
        createdAt: po.completedDate,
      });
    }
  }
  console.log(`✅ ${plannedOrders.length} pedidos históricos concluídos com vendas e ledger.\n`);

  // 10. Pedidos Ativos no Kanban de Hoje (PENDING, READY, DRAFT, CANCELLED)
  console.log('📌 Criando pedidos ativos de hoje para o Board Kanban...');

  const createActiveOrder = async (spec: {
    customer: Customer;
    status: OrderStatus;
    items: Array<{ productName: string; qty: number }>;
    deliveryFee: number;
    minutesAgo: number;
    acknowledged?: boolean;
  }) => {
    const orderTime = new Date(now.getTime() - spec.minutesAgo * 60000);
    const resolvedItems = spec.items.map((it) => ({
      product: getProduct(it.productName),
      qty: it.qty,
    }));
    const totalPrice = resolvedItems.reduce(
      (acc, it) => acc + it.qty * Number(it.product.price),
      0
    );

    const order = await prisma.order.create({
      data: {
        customerId: spec.customer.id,
        status: spec.status,
        totalPrice,
        deliveryFee: spec.deliveryFee,
        address: spec.customer.address,
        acknowledgedAt: spec.acknowledged ? orderTime : null,
        createdAt: orderTime,
        updatedAt: orderTime,
        items: {
          create: resolvedItems.map((it) => ({
            productId: it.product.id,
            quantity: it.qty,
            unitPrice: it.product.price,
          })),
        },
      },
    });

    for (const it of resolvedItems) {
      pushLedger({
        productId: it.product.id,
        quantity: -it.qty,
        type: LedgerOperationType.RESERVE,
        orderId: order.id,
        createdAt: orderTime,
      });
      if (spec.status === OrderStatus.CANCELLED) {
        pushLedger({
          productId: it.product.id,
          quantity: it.qty,
          type: LedgerOperationType.RELEASE,
          orderId: order.id,
          createdAt: new Date(orderTime.getTime() + 5 * 60000),
        });
      }
    }
  };

  // Em Preparo (PENDING)
  await createActiveOrder({
    customer: createdCustomers[0],
    status: OrderStatus.PENDING,
    items: [
      { productName: 'Cookie Pistache Supremo & Choc Branco', qty: 2 },
      { productName: 'Soda Italiana de Frutas Vermelhas 400ml', qty: 1 },
    ],
    deliveryFee: 2.0,
    minutesAgo: 15,
    acknowledged: true,
  });
  await createActiveOrder({
    customer: createdCustomers[1],
    status: OrderStatus.PENDING,
    items: [
      { productName: 'Cookie Nutella & Leite Ninho', qty: 2 },
      { productName: 'Cookie Double Chocolate Intenso', qty: 2 },
    ],
    deliveryFee: 2.0,
    minutesAgo: 25,
    acknowledged: true,
  });
  await createActiveOrder({
    customer: createdCustomers[2],
    status: OrderStatus.PENDING,
    items: [
      { productName: 'Cookie Red Velvet com Cream Cheese', qty: 3 },
      { productName: 'Chocolate Quente Cremoso Belga 250ml', qty: 1 },
    ],
    deliveryFee: 5.0,
    minutesAgo: 35,
  });
  await createActiveOrder({
    customer: createdCustomers[3],
    status: OrderStatus.PENDING,
    items: [{ productName: 'Cookie Clássico Gotas Belga 54%', qty: 4 }],
    deliveryFee: 0.0,
    minutesAgo: 8,
  });

  // Prontos (READY — agrupados em Em Preparo no Kanban)
  await createActiveOrder({
    customer: createdCustomers[4],
    status: OrderStatus.READY,
    items: [
      { productName: 'Cookie Doce de Leite & Flor de Sal', qty: 2 },
      { productName: 'Leite Gelado Aromatizado com Fava de Baunilha', qty: 1 },
    ],
    deliveryFee: 2.0,
    minutesAgo: 45,
    acknowledged: true,
  });
  await createActiveOrder({
    customer: createdCustomers[5],
    status: OrderStatus.READY,
    items: [
      { productName: 'Cookie Triplo Chocolate Belga', qty: 2 },
      { productName: 'Cookie Churros & Doce de Leite', qty: 2 },
    ],
    deliveryFee: 2.0,
    minutesAgo: 50,
    acknowledged: true,
  });
  await createActiveOrder({
    customer: createdCustomers[6],
    status: OrderStatus.READY,
    items: [
      { productName: 'Cookie Sazonal Cenoura & Brigadeiro', qty: 2 },
      { productName: 'Suco de Laranja Integral 300ml', qty: 1 },
    ],
    deliveryFee: 0.0,
    minutesAgo: 20,
    acknowledged: true,
  });

  // Rascunhos (DRAFT)
  await createActiveOrder({
    customer: createdCustomers[7],
    status: OrderStatus.DRAFT,
    items: [
      { productName: 'Cookie Clássico Gotas Belga 54%', qty: 1 },
      { productName: 'Cookie Dark & White Black Cacau', qty: 1 },
    ],
    deliveryFee: 2.0,
    minutesAgo: 5,
  });
  await createActiveOrder({
    customer: createdCustomers[8],
    status: OrderStatus.DRAFT,
    items: [{ productName: 'Cookie Pistache Supremo & Choc Branco', qty: 1 }],
    deliveryFee: 2.0,
    minutesAgo: 2,
  });

  // Cancelados (CANCELLED)
  await createActiveOrder({
    customer: createdCustomers[9],
    status: OrderStatus.CANCELLED,
    items: [{ productName: 'Cookie Nutella & Leite Ninho', qty: 3 }],
    deliveryFee: 2.0,
    minutesAgo: 240,
  });
  await createActiveOrder({
    customer: createdCustomers[10],
    status: OrderStatus.CANCELLED,
    items: [{ productName: 'Cookie Churros & Doce de Leite', qty: 2 }],
    deliveryFee: 2.0,
    minutesAgo: 1080,
  });

  // 11. Ajuste intencional de 1 insumo crítico (Pasta Pura de Pistache) para demonstrar alerta de estoque baixo
  const pastaPistache = getProduct('Pasta Pura de Pistache');
  const currentPistache = runningStock.get(pastaPistache.id) || 0;
  if (currentPistache > 0.18) {
    pushLedger({
      productId: pastaPistache.id,
      quantity: -(currentPistache - 0.15),
      type: LedgerOperationType.STOCK_ADJUSTMENT,
      notes: 'Ajuste de inventário físico semanal (pote quase no fim)',
      createdAt: daysAgo(1, 18, 0),
    });
  }

  // Persiste todas as movimentações do Ledger em lote
  console.log(`📒 Gravando ${ledgerBuffer.length} lançamentos contábeis no Ledger...`);
  const chunkSize = 500;
  for (let i = 0; i < ledgerBuffer.length; i += chunkSize) {
    await prisma.ledgerEntry.createMany({
      data: ledgerBuffer.slice(i, i + chunkSize),
    });
  }
  console.log('✅ Ledger gravado com sucesso!\n');

  // 12. Resumo executivo da cadeia produtiva e CMV recursivo
  console.log('🎉 [Haru Control] Seed concluído com sucesso!');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`• Categorias: 7 | Subcategorias: 13`);
  console.log(`• Produtos totais: ${productsByName.size} (Matérias-Primas, Recheios, Massas Base, Massas Boleadas Congeladas, Cookies e Bebidas)`);
  console.log(`• Fichas Técnicas (BOM): ${recipesData.length} receitas (${totalRecipeItems} ingredientes em 4 níveis)`);
  console.log(`• Clientes fictícios: ${createdCustomers.length}`);
  console.log(`• Pedidos Concluídos (30 dias): ${plannedOrders.length} | Descartes (WASTE): ${plannedWastes.length}`);
  console.log(`• Pedidos Ativos no Kanban: 4 PENDING, 3 READY, 2 DRAFT, 2 CANCELLED`);
  console.log(`• Lançamentos contábeis no Ledger: ${ledgerBuffer.length}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('\n💰 Conferência de CMV Recursivo (4 níveis) & Estoque Atual dos Cookies:');
  for (const entry of cookieCatalog) {
    const cookie = getProduct(entry.cookieName);
    const boleada = getProduct(entry.boleadaName);
    const cmv = calculateRecursiveBomCost(costableMap.get(cookie.id)!, costableMap);
    const sellPrice = Number(cookie.price);
    const marginPct = sellPrice > 0 ? ((sellPrice - cmv.unitCost) / sellPrice) * 100 : 0;
    const readyQty = Math.round((runningStock.get(cookie.id) || 0) * 100) / 100;
    const frozenQty = Math.round((runningStock.get(boleada.id) || 0) * 100) / 100;
    console.log(
      `  • ${cookie.name.padEnd(40)} | Venda: R$ ${sellPrice.toFixed(2).padStart(5)} | CMV: R$ ${cmv.unitCost.toFixed(2).padStart(4)} (${marginPct.toFixed(0)}%) | Prontos: ${String(readyQty).padStart(2)} un | Congeladas: ${String(frozenQty).padStart(2)} un`
    );
  }
  console.log('');
}

main()
  .catch((e) => {
    console.error('❌ Erro durante a execução do seed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
