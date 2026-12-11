import { Injectable } from "@nestjs/common";
import { OrderStatus } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  areUnitsCompatible,
  convertProductQuantity,
  convertQuantity,
  getParentRecipeBatchFactor,
  normalizeUnit,
} from "@haru-control/utils";
import {
  BakingSuggestionDayBreakdown,
  BakingSuggestionItem,
  BakingSuggestionResponse,
  ConsolidatedIngredient,
  MissingIngredient,
} from "@haru-control/types";

@Injectable()
export class BakingSuggestionService {
  constructor(private readonly prisma: PrismaService) {}

  private parseLocalDate(dateStr: string): Date {
    const [year, month, day] = dateStr.split("-").map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }

  private formatDateToString(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  private formatUtcDateToBrazilDateString(date: Date): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  }

  async getBakingSuggestion(
    startDateStr?: string,
    targetDateStr?: string,
    safetyMargin: number = 0.1
  ): Promise<BakingSuggestionResponse> {
    const today = new Date();
    const todayStr = this.formatUtcDateToBrazilDateString(today);

    const effectiveStartStr = startDateStr || todayStr;
    const effectiveTargetStr = targetDateStr || effectiveStartStr;

    const startDate = this.parseLocalDate(effectiveStartStr);
    let targetDate = this.parseLocalDate(effectiveTargetStr);

    if (targetDate < startDate) {
      targetDate = new Date(startDate);
    }

    // 1. Monta lista de dias do período planejado
    const dayNames = [
      "Domingo",
      "Segunda",
      "Terça",
      "Quarta",
      "Quinta",
      "Sexta",
      "Sábado",
    ];
    const dayShortNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

    const calendarDays: {
      dateStr: string;
      date: Date;
      dayOfWeek: number;
      dayName: string;
      shortName: string;
    }[] = [];

    const curr = new Date(startDate);
    while (curr <= targetDate) {
      const dOfWeek = curr.getDay();
      calendarDays.push({
        dateStr: this.formatDateToString(curr),
        date: new Date(curr),
        dayOfWeek: dOfWeek,
        dayName: dayNames[dOfWeek],
        shortName: dayShortNames[dOfWeek],
      });
      curr.setDate(curr.getDate() + 1);
    }

    // 2. Busca data do primeiro pedido registrado na loja para determinar o início real do histórico
    const earliestOrder = await this.prisma.order.findFirst({
      where: {
        status: OrderStatus.COMPLETED,
      },
      orderBy: {
        createdAt: "asc",
      },
      select: {
        createdAt: true,
      },
    });
    const earliestOrderDateStr = earliestOrder
      ? this.formatUtcDateToBrazilDateString(new Date(earliestOrder.createdAt))
      : null;

    // 3. Busca histórico de pedidos concluídos das últimas semanas baseado em createdAt
    const minHistoryDate = new Date(startDate);
    minHistoryDate.setDate(minHistoryDate.getDate() - 36);
    minHistoryDate.setHours(0, 0, 0, 0);

    const completedOrders = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.COMPLETED,
        createdAt: {
          gte: minHistoryDate,
        },
      },
      include: {
        items: true,
      },
    });

    // Mapeamento: data (YYYY-MM-DD no fuso BR) -> Map<productId, totalQuantitySold>
    const salesByDateAndProduct = new Map<string, Map<string, number>>();

    for (const order of completedOrders) {
      const dateKey = this.formatUtcDateToBrazilDateString(new Date(order.createdAt));
      let prodMap = salesByDateAndProduct.get(dateKey);
      if (!prodMap) {
        prodMap = new Map<string, number>();
        salesByDateAndProduct.set(dateKey, prodMap);
      }
      for (const item of order.items) {
        const currentQty = prodMap.get(item.productId) || 0;
        prodMap.set(item.productId, currentQty + Number(item.quantity));
      }
    }

    // 4. Busca produtos vendáveis com suas categorias, subcategorias e receitas (BOM)
    const products = await this.prisma.product.findMany({
      where: {
        isSellable: true,
      },
      include: {
        category: true,
        subcategory: true,
        recipeItems: {
          include: {
            child: true,
          },
        },
      },
      orderBy: [
        { category: { name: "asc" } },
        { subcategory: { name: "asc" } },
        { name: "asc" },
      ],
    });

    // 5. Saldo atual de todos os produtos do estoque via Ledger
    const ledgerAggregates = await this.prisma.ledgerEntry.groupBy({
      by: ["productId"],
      _sum: {
        quantity: true,
      },
    });

    const stockMap = new Map<string, number>();
    for (const entry of ledgerAggregates) {
      stockMap.set(entry.productId, Number(entry._sum.quantity || 0));
    }

    // 6. Para cada produto, calcular a previsão ponderada, equação e checagem BOM
    const items: BakingSuggestionItem[] = [];
    const consolidatedMap = new Map<
      string,
      {
        productId: string;
        productName: string;
        unit: string;
        recipeYield: number | null;
        recipeYieldUnit: string | null;
        totalRequired: number;
        usedByProducts: { productName: string; quantity: number }[];
      }
    >();

    for (const product of products) {
      const currentStock = stockMap.get(product.id) || 0;
      const dailyForecast: BakingSuggestionDayBreakdown[] = [];
      let totalPredictedDemand = 0;

      const productCreatedAtStr = product.createdAt
        ? this.formatUtcDateToBrazilDateString(new Date(product.createdAt))
        : null;

      for (const day of calendarDays) {
        // Busca até 4 semanas anteriores relativas a este dia da semana
        const qWeights = [4, 3, 2, 1];
        let weightedSum = 0;
        let weightSum = 0;

        for (let w = 1; w <= 4; w++) {
          const pastDate = new Date(day.date);
          pastDate.setDate(pastDate.getDate() - w * 7);
          const pastKey = this.formatDateToString(pastDate);

          // Uma semana só compõe o divisor (weightSum) se já existia histórico para a loja e para o produto
          const isBeforeStoreHistory =
            earliestOrderDateStr && pastKey < earliestOrderDateStr;
          const isBeforeProductCreation =
            productCreatedAtStr && pastKey < productCreatedAtStr;

          if (isBeforeStoreHistory || isBeforeProductCreation) {
            // Semana anterior ao início dos dados — não penaliza dividindo por semanas fantasmas
            continue;
          }

          const pastSales = salesByDateAndProduct.get(pastKey)?.get(product.id) || 0;
          const weight = qWeights[w - 1];
          weightedSum += pastSales * weight;
          weightSum += weight;
        }

        let predictedForDay = 0;
        if (weightSum > 0) {
          predictedForDay = Number((weightedSum / weightSum).toFixed(2));
        } else {
          // Fallback para produto novo (sem amostragem no mesmo dia da semana):
          const recentDaysSales: number[] = [];
          for (const [dKey, pMap] of salesByDateAndProduct.entries()) {
            if (!productCreatedAtStr || dKey >= productCreatedAtStr) {
              const qty = pMap.get(product.id) || 0;
              if (qty > 0) recentDaysSales.push(qty);
            }
          }
          if (recentDaysSales.length > 0) {
            const sumSales = recentDaysSales.reduce((a, b) => a + b, 0);
            predictedForDay = Number((sumSales / recentDaysSales.length).toFixed(2));
          }
        }

        dailyForecast.push({
          date: day.dateStr,
          dayOfWeek: day.dayOfWeek,
          dayName: day.dayName,
          shortName: day.shortName,
          predictedSales: predictedForDay,
        });

        totalPredictedDemand += predictedForDay;
      }

      // Arredonda a demanda total com margem de segurança sempre para cima (inteiro)
      const totalDemandWithMargin = Math.ceil(
        Number((totalPredictedDemand * (1 + safetyMargin)).toFixed(4))
      );

      // Necessidade líquida deduzindo estoque, sempre arredondando para cima
      const netNeeded = Math.max(
        0,
        Math.ceil(totalDemandWithMargin - Math.max(0, currentStock))
      );

      const suggestedBake = netNeeded;

      // Checagem informativa da Ficha Técnica (BOM) — NÃO BLOQUEANTE
      const missingIngredients: MissingIngredient[] = [];

      if (product.recipeItems && product.recipeItems.length > 0 && suggestedBake > 0) {
        for (const recipeItem of product.recipeItems) {
          const childProduct = recipeItem.child;
          const recipeUnit = recipeItem.unit || childProduct.unit;
          let requiredInStockUnit = 0;

          try {
            const singleConverted = convertProductQuantity(
              Number(recipeItem.quantity),
              recipeUnit,
              childProduct
            );
            const batchFactor = getParentRecipeBatchFactor(product);
            requiredInStockUnit = Number(((singleConverted / batchFactor) * suggestedBake).toFixed(4));
          } catch {
            requiredInStockUnit = Number(recipeItem.quantity) * suggestedBake;
          }

          const availableStock = stockMap.get(childProduct.id) || 0;

          // Acumula demanda consolidada deste insumo em toda a fornada
          const existingConsolidated = consolidatedMap.get(childProduct.id) || {
            productId: childProduct.id,
            productName: childProduct.name,
            unit: childProduct.unit,
            recipeYield:
              childProduct.recipeYield != null ? Number(childProduct.recipeYield) : null,
            recipeYieldUnit: childProduct.recipeYieldUnit || null,
            totalRequired: 0,
            usedByProducts: [],
          };
          existingConsolidated.totalRequired = Number(
            (existingConsolidated.totalRequired + requiredInStockUnit).toFixed(4)
          );
          existingConsolidated.usedByProducts.push({
            productName: product.name,
            quantity: requiredInStockUnit,
          });
          consolidatedMap.set(childProduct.id, existingConsolidated);

          if (availableStock < requiredInStockUnit) {
            missingIngredients.push({
              productId: childProduct.id,
              productName: childProduct.name,
              unit: childProduct.unit,
              required: requiredInStockUnit,
              available: availableStock,
              missing: Number((requiredInStockUnit - availableStock).toFixed(4)),
            });
          }
        }
      }

      items.push({
        productId: product.id,
        productName: product.name,
        categoryName: product.category?.name,
        subcategoryName: product.subcategory?.name,
        unit: product.unit || "un",
        currentStock,
        dailyForecast,
        totalDemand: totalDemandWithMargin,
        safetyMargin,
        netNeeded,
        suggestedBake,
        hasSufficientIngredients: missingIngredients.length === 0,
        missingIngredients,
      });
    }

    // 7. Consolida demanda total de insumos/massas entre TODOS os cookies da fornada
    const consolidatedIngredients: ConsolidatedIngredient[] = Array.from(
      consolidatedMap.values()
    )
      .map((entry) => {
        const available = Number((stockMap.get(entry.productId) || 0).toFixed(4));
        const required = Number(entry.totalRequired.toFixed(4));
        const missing = Math.max(0, Number((required - available).toFixed(4)));

        let batchesNeeded: number | null = null;
        let batchesMissing: number | null = null;

        if (entry.recipeYield && entry.recipeYield > 0 && entry.recipeYieldUnit) {
          const stockUnit = normalizeUnit(entry.unit);
          const yieldUnit = normalizeUnit(entry.recipeYieldUnit);
          if (areUnitsCompatible(stockUnit, yieldUnit)) {
            const reqInYield = convertQuantity(required, stockUnit, yieldUnit);
            const missInYield = convertQuantity(missing, stockUnit, yieldUnit);
            batchesNeeded = Number((reqInYield / entry.recipeYield).toFixed(2));
            batchesMissing = Number((missInYield / entry.recipeYield).toFixed(2));
          } else {
            // Ex: Massa em 'un' com rendimento 1600g -> required já está em unidades/receitas
            batchesNeeded = Number(required.toFixed(2));
            batchesMissing = Number(missing.toFixed(2));
          }
        }

        return {
          productId: entry.productId,
          productName: entry.productName,
          unit: entry.unit,
          required,
          available,
          missing,
          batchesNeeded,
          batchesMissing,
          recipeYield: entry.recipeYield,
          recipeYieldUnit: entry.recipeYieldUnit,
          usedByProducts: entry.usedByProducts,
        };
      })
      .sort((a, b) => {
        if ((b.missing > 0 ? 1 : 0) !== (a.missing > 0 ? 1 : 0)) {
          return (b.missing > 0 ? 1 : 0) - (a.missing > 0 ? 1 : 0);
        }
        return a.productName.localeCompare(b.productName);
      });

    return {
      startDate: this.formatDateToString(startDate),
      targetDate: this.formatDateToString(targetDate),
      daysCount: calendarDays.length,
      safetyMargin,
      items,
      consolidatedIngredients,
    };
  }
}
