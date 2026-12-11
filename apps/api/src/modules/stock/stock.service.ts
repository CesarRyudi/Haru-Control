import { BadRequestException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { LedgerOperationType, Prisma, WasteReason } from "@prisma/client";
import { randomUUID } from "crypto";
import { PrismaService } from "../../prisma/prisma.service";
import {
  calculateRecursiveBomCost,
  convertProductQuantity,
  CostableProduct,
  getParentRecipeBatchFactor,
} from "@haru-control/utils";
import { StockLedgerHistoryItem } from "@haru-control/types";

const REVERSIBLE_TYPES: LedgerOperationType[] = [
  LedgerOperationType.MANUFACTURING_PRODUCTION,
  LedgerOperationType.STOCK_IN,
  LedgerOperationType.WASTE,
  LedgerOperationType.STOCK_ADJUSTMENT,
];

@Injectable()
export class StockService {
  private readonly logger = new Logger(StockService.name);

  constructor(private prisma: PrismaService) {}

  async addStock(
    productId: string,
    quantity: number,
    notes?: string
  ): Promise<{ success: boolean; warnings?: string[] }> {
    const numQty = Number(quantity);
    if (isNaN(numQty) || numQty <= 0) {
      throw new BadRequestException("A quantidade deve ser maior que zero");
    }

    this.logger.debug(`Adding stock: productId=${productId}, quantity=${numQty}, notes=${notes}`);

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: {
        recipeItems: {
          include: { child: true },
        },
      },
    });

    if (!product) {
      throw new NotFoundException("Produto não encontrado");
    }

    const warnings: string[] = [];

    // Se o produto possui receita cadastrada (Ficha Técnica / BOM)
    if (product.recipeItems && product.recipeItems.length > 0) {
      const batchFactor = getParentRecipeBatchFactor(product);
      const batchId = randomUUID();

      const requiredIngredients = product.recipeItems.map((item) => {
        let requiredInStockUnit: number;
        const recipeUnit = item.unit || item.child.unit;
        try {
          const singleConverted = convertProductQuantity(
            Number(item.quantity),
            recipeUnit,
            item.child
          );
          requiredInStockUnit = Number(((singleConverted / batchFactor) * numQty).toFixed(6));
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          throw new BadRequestException(
            `Erro na receita de '${product.name}' com o ingrediente '${item.child.name}': ${msg}`
          );
        }

        return {
          productId: item.childId,
          productName: item.child.name,
          stockUnit: item.child.unit,
          recipeUnit: item.unit,
          requiredQuantity: requiredInStockUnit,
        };
      });

      await this.prisma.$transaction(async (tx) => {
        // 1. Consome os ingredientes da receita (MANUFACTURING_CONSUMPTION)
        for (const ing of requiredIngredients) {
          const currentStock = await tx.ledgerEntry.aggregate({
            where: { productId: ing.productId },
            _sum: { quantity: true },
          });

          const stockAvailable = Number(currentStock._sum.quantity || 0);
          if (stockAvailable < ing.requiredQuantity) {
            warnings.push(
              `Estoque insuficiente para o insumo "${ing.productName}". Disponível: ${stockAvailable} ${ing.stockUnit}, Necessário: ${ing.requiredQuantity} ${ing.stockUnit}`
            );
          }

          await tx.ledgerEntry.create({
            data: {
              productId: ing.productId,
              quantity: -ing.requiredQuantity,
              type: LedgerOperationType.MANUFACTURING_CONSUMPTION,
              batchId,
              notes: notes?.trim()
                ? `Consumo para ${numQty} ${product.unit || "un"} de ${product.name}: ${notes.trim()}`
                : `Consumo para produção de ${numQty} ${product.unit || "un"} de ${product.name}`,
            },
          });
        }

        // 2. Registra a produção do item final (MANUFACTURING_PRODUCTION)
        await tx.ledgerEntry.create({
          data: {
            productId: product.id,
            quantity: numQty,
            type: LedgerOperationType.MANUFACTURING_PRODUCTION,
            batchId,
            notes: notes?.trim() || `Produção de ${numQty} ${product.unit || "un"}`,
          },
        });
      });
    } else {
      // Produto sem receita (insumo / compra direta de fornecedor)
      await this.prisma.ledgerEntry.create({
        data: {
          productId: product.id,
          quantity: numQty,
          type: LedgerOperationType.STOCK_IN,
          notes: notes?.trim() || null,
        },
      });
    }

    return {
      success: true,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  async addStockBatch(
    items: { productId: string; quantity: number }[],
    notes?: string
  ): Promise<{ success: boolean; warnings?: string[] }> {
    if (!items || items.length === 0) {
      throw new BadRequestException("Nenhum item informado para entrada de estoque");
    }

    const validItems = items.filter((item) => Number(item.quantity) > 0);
    if (validItems.length === 0) {
      throw new BadRequestException("Todos os itens devem ter quantidade maior que zero");
    }

    this.logger.debug(`Adding stock batch: count=${validItems.length}, notes=${notes}`);

    const productIds = validItems.map((item) => item.productId);
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: {
        recipeItems: {
          include: { child: true },
        },
      },
    });

    const productsMap = new Map(products.map((p) => [p.id, p]));
    const warnings: string[] = [];

    await this.prisma.$transaction(async (tx) => {
      for (const item of validItems) {
        const product = productsMap.get(item.productId);
        if (!product) continue;
        const numQty = Number(item.quantity);

        if (product.recipeItems && product.recipeItems.length > 0) {
          const batchFactor = getParentRecipeBatchFactor(product);
          const batchId = randomUUID();

          for (const recipeItem of product.recipeItems) {
            const recipeUnit = recipeItem.unit || recipeItem.child.unit;
            let requiredInStockUnit: number;
            try {
              const singleConverted = convertProductQuantity(
                Number(recipeItem.quantity),
                recipeUnit,
                recipeItem.child
              );
              requiredInStockUnit = Number(((singleConverted / batchFactor) * numQty).toFixed(6));
            } catch (err: unknown) {
              const msg = err instanceof Error ? err.message : String(err);
              throw new BadRequestException(
                `Erro na receita de '${product.name}' com o ingrediente '${recipeItem.child.name}': ${msg}`
              );
            }

            const currentStock = await tx.ledgerEntry.aggregate({
              where: { productId: recipeItem.childId },
              _sum: { quantity: true },
            });

            const stockAvailable = Number(currentStock._sum.quantity || 0);
            if (stockAvailable < requiredInStockUnit) {
              warnings.push(
                `Estoque insuficiente para o insumo "${recipeItem.child.name}". Disponível: ${stockAvailable} ${recipeItem.child.unit}, Necessário: ${requiredInStockUnit} ${recipeItem.child.unit}`
              );
            }

            await tx.ledgerEntry.create({
              data: {
                productId: recipeItem.childId,
                quantity: -requiredInStockUnit,
                type: LedgerOperationType.MANUFACTURING_CONSUMPTION,
                batchId,
                notes: notes?.trim()
                  ? `Consumo para ${numQty} ${product.unit || "un"} de ${product.name}: ${notes.trim()}`
                  : `Consumo para produção de ${numQty} ${product.unit || "un"} de ${product.name}`,
              },
            });
          }

          await tx.ledgerEntry.create({
            data: {
              productId: product.id,
              quantity: numQty,
              type: LedgerOperationType.MANUFACTURING_PRODUCTION,
              batchId,
              notes: notes?.trim() || `Produção de ${numQty} ${product.unit || "un"}`,
            },
          });
        } else {
          await tx.ledgerEntry.create({
            data: {
              productId: product.id,
              quantity: numQty,
              type: LedgerOperationType.STOCK_IN,
              notes: notes?.trim() || null,
            },
          });
        }
      }
    });

    return {
      success: true,
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }

  async adjustStock(productId: string, quantity: number): Promise<void> {
    this.logger.debug(`Adjusting stock: productId=${productId}, quantity=${quantity}`);
    await this.prisma.ledgerEntry.create({
      data: {
        productId: productId,
        quantity: Number(quantity),
        type: LedgerOperationType.STOCK_ADJUSTMENT,
      },
    });
  }

  async getLedgerHistory(
    productId?: string,
    limit: number = 40
  ): Promise<StockLedgerHistoryItem[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 40, 1), 200);
    const where: Prisma.LedgerEntryWhereInput = {};
    if (productId) {
      where.productId = productId;
    }

    const [entries, correctionNotes] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where,
        include: {
          product: {
            select: { id: true, name: true, unit: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: safeLimit,
      }),
      this.prisma.ledgerEntry.findMany({
        where: {
          type: LedgerOperationType.CORRECTION,
          notes: { startsWith: "[ESTORNO:" },
        },
        select: { notes: true },
      }),
    ]);

    const reversedKeys = new Set<string>();
    for (const c of correctionNotes) {
      const match = c.notes?.match(/^\[ESTORNO:([^\]]+)\]/);
      if (match?.[1]) {
        reversedKeys.add(match[1]);
      }
    }

    return entries.map((entry) => {
      const refKey = entry.batchId || entry.id;
      const isReversed = reversedKeys.has(refKey);
      const canReverse =
        !isReversed &&
        !entry.orderId &&
        REVERSIBLE_TYPES.includes(entry.type);

      return {
        id: entry.id,
        productId: entry.productId,
        productName: entry.product?.name || "Produto Desconhecido",
        productUnit: entry.product?.unit || "un",
        quantity: Number(entry.quantity),
        type: entry.type,
        wasteReason: entry.wasteReason,
        notes: entry.notes,
        orderId: entry.orderId,
        batchId: entry.batchId,
        isReversed,
        canReverse,
        createdAt: entry.createdAt.toISOString(),
      };
    });
  }

  async reverseLedgerEntry(
    entryId: string
  ): Promise<{ success: boolean; reversedCount: number; restoredIngredientsCount: number }> {
    const target = await this.prisma.ledgerEntry.findUnique({
      where: { id: entryId },
      include: {
        product: { select: { name: true, unit: true } },
      },
    });

    if (!target) {
      throw new NotFoundException("Movimentação de estoque não encontrada.");
    }

    if (target.orderId) {
      throw new BadRequestException(
        "Movimentações vinculadas a pedidos devem ser alteradas editando ou cancelando o pedido."
      );
    }

    if (!REVERSIBLE_TYPES.includes(target.type)) {
      if (target.type === LedgerOperationType.MANUFACTURING_CONSUMPTION) {
        throw new BadRequestException(
          "Para estornar o consumo de insumos, estorne o lançamento de produção correspondente."
        );
      }
      throw new BadRequestException(
        "Este tipo de movimentação não pode ser estornado diretamente."
      );
    }

    const refKey = target.batchId || target.id;
    const tagPrefix = `[ESTORNO:${refKey}]`;

    const alreadyReversed = await this.prisma.ledgerEntry.findFirst({
      where: {
        type: LedgerOperationType.CORRECTION,
        notes: { startsWith: tagPrefix },
      },
    });

    if (alreadyReversed) {
      throw new BadRequestException("Esta movimentação já foi estornada anteriormente.");
    }

    const entriesToReverse = target.batchId
      ? await this.prisma.ledgerEntry.findMany({
          where: {
            batchId: target.batchId,
            type: {
              in: [
                LedgerOperationType.MANUFACTURING_PRODUCTION,
                LedgerOperationType.MANUFACTURING_CONSUMPTION,
              ],
            },
          },
          include: {
            product: { select: { name: true, unit: true } },
          },
        })
      : [target];

    let restoredIngredientsCount = 0;

    await this.prisma.$transaction(async (tx) => {
      for (const entry of entriesToReverse) {
        const invertedQty = Number((-Number(entry.quantity)).toFixed(6));
        if (entry.type === LedgerOperationType.MANUFACTURING_CONSUMPTION) {
          restoredIngredientsCount++;
        }

        await tx.ledgerEntry.create({
          data: {
            productId: entry.productId,
            quantity: invertedQty,
            type: LedgerOperationType.CORRECTION,
            batchId: target.batchId || null,
            notes: `${tagPrefix} Estorno de ${entry.type === LedgerOperationType.MANUFACTURING_CONSUMPTION ? "consumo" : "lançamento"} (${entry.product?.name || "item"})`,
          },
        });
      }
    });

    return {
      success: true,
      reversedCount: entriesToReverse.length,
      restoredIngredientsCount,
    };
  }

  async recordWaste(
    productId: string,
    quantity: number,
    reason: WasteReason,
    notes?: string
  ): Promise<void> {
    const numQty = Number(quantity);
    if (isNaN(numQty) || numQty <= 0) {
      throw new BadRequestException("A quantidade de descarte deve ser maior que zero");
    }

    const product = await this.prisma.product.findUnique({
      where: { id: productId },
    });

    if (!product) {
      throw new NotFoundException("Produto não encontrado");
    }

    this.logger.debug(`Recording waste: productId=${productId}, quantity=${numQty}, reason=${reason}, notes=${notes}`);

    await this.prisma.ledgerEntry.create({
      data: {
        productId,
        quantity: -Math.abs(numQty),
        type: LedgerOperationType.WASTE,
        wasteReason: reason,
        notes: notes?.trim() || null,
      },
    });
  }

  async recordWasteBatch(
    items: { productId: string; quantity: number }[],
    reason: WasteReason,
    notes?: string
  ): Promise<void> {
    if (!items || items.length === 0) {
      throw new BadRequestException("Nenhum item informado para descarte");
    }

    const validItems = items.filter((item) => Number(item.quantity) > 0);
    if (validItems.length === 0) {
      throw new BadRequestException("Todos os itens devem ter quantidade maior que zero");
    }

    this.logger.debug(`Recording waste batch: count=${validItems.length}, reason=${reason}, notes=${notes}`);

    await this.prisma.$transaction(
      validItems.map((item) =>
        this.prisma.ledgerEntry.create({
          data: {
            productId: item.productId,
            quantity: -Math.abs(Number(item.quantity)),
            type: LedgerOperationType.WASTE,
            wasteReason: reason,
            notes: notes?.trim() || null,
          },
        })
      )
    );
  }

  calculateProductCost(
    product: CostableProduct,
    productsMap?: Map<string, CostableProduct>
  ): number {
    if (!product) return 0;
    const costInfo = calculateRecursiveBomCost(product, productsMap);
    return Number(costInfo.unitCost.toFixed(2));
  }

  async getWasteHistory(startDate?: string, endDate?: string) {
    let startDateTime: Date | undefined;
    let endDateTime: Date | undefined;

    if (startDate && endDate) {
      const [sYear, sMonth, sDay] = startDate.split("-").map(Number);
      const [eYear, eMonth, eDay] = endDate.split("-").map(Number);
      startDateTime = new Date(sYear, sMonth - 1, sDay, 0, 0, 0, 0);
      endDateTime = new Date(eYear, eMonth - 1, eDay, 23, 59, 59, 999);
    }

    const where: Prisma.LedgerEntryWhereInput = {
      type: LedgerOperationType.WASTE,
    };

    if (startDateTime && endDateTime) {
      where.createdAt = {
        gte: startDateTime,
        lte: endDateTime,
      };
    }

    const [entries, allProducts] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where,
        include: {
          product: {
            include: {
              category: true,
              recipeItems: {
                include: {
                  child: true,
                },
              },
            },
          },
        },
        orderBy: {
          createdAt: "desc",
        },
      }),
      this.prisma.product.findMany({
        include: {
          recipeItems: {
            include: {
              child: true,
            },
          },
        },
      }),
    ]);

    const productsMap = new Map<string, CostableProduct>();
    for (const p of allProducts) {
      productsMap.set(p.id, {
        id: p.id,
        unit: p.unit,
        price: Number(p.price),
        recipeYield: p.recipeYield != null ? Number(p.recipeYield) : null,
        recipeYieldUnit: p.recipeYieldUnit,
        recipeItems: p.recipeItems.map((ri) => ({
          childId: ri.childId,
          quantity: Number(ri.quantity),
          unit: ri.unit,
          child: {
            id: ri.child.id,
            unit: ri.child.unit,
            price: Number(ri.child.price),
            recipeYield: ri.child.recipeYield != null ? Number(ri.child.recipeYield) : null,
            recipeYieldUnit: ri.child.recipeYieldUnit,
          },
        })),
      });
    }

    return entries.map((entry) => {
      const product = entry.product;
      const costable = product ? productsMap.get(product.id) : undefined;
      const unitCost = costable
        ? this.calculateProductCost(costable, productsMap)
        : Number(product?.price || 0);
      const qty = Math.abs(Number(entry.quantity));
      const totalCost = Number((qty * unitCost).toFixed(2));

      return {
        id: entry.id,
        productId: entry.productId,
        productName: product?.name || "Produto Desconhecido",
        categoryName: product?.category?.name || "Sem Categoria",
        unit: product?.unit || "un",
        quantity: qty,
        wasteReason: entry.wasteReason,
        notes: entry.notes,
        unitCost,
        totalCost,
        createdAt: entry.createdAt,
      };
    });
  }

  async getWasteMetrics(startDate?: string, endDate?: string) {
    const history = await this.getWasteHistory(startDate, endDate);

    let totalQuantity = 0;
    let estimatedLossCost = 0;

    const reasonMap = new Map<
      WasteReason,
      { reason: WasteReason; quantity: number; estimatedCost: number }
    >();

    const productMap = new Map<
      string,
      {
        productId: string;
        productName: string;
        unit: string;
        quantity: number;
        estimatedCost: number;
        reasonCounts: Record<string, number>;
      }
    >();

    const REASON_LABELS: Record<string, string> = {
      EXPIRED: "Validade Vencida",
      DAMAGE: "Quebra / Avaria",
      BAKING_FAILURE: "Falha de Forno / Preparo",
      TASTING: "Teste / Degustação",
      OTHER: "Outro Motivo",
    };

    const REASON_ICONS: Record<string, string> = {
      EXPIRED: "⏳",
      DAMAGE: "💥",
      BAKING_FAILURE: "🔥",
      TASTING: "🍴",
      OTHER: "📝",
    };

    for (const item of history) {
      const qty = Number(item.quantity || 0);
      const cost = Number(item.totalCost || 0);

      totalQuantity += qty;
      estimatedLossCost += cost;

      const reason = item.wasteReason as WasteReason;
      if (reason) {
        const rEntry = reasonMap.get(reason) || {
          reason,
          quantity: 0,
          estimatedCost: 0,
        };
        rEntry.quantity += qty;
        rEntry.estimatedCost += cost;
        reasonMap.set(reason, rEntry);
      }

      const pEntry = productMap.get(item.productId) || {
        productId: item.productId,
        productName: item.productName,
        unit: item.unit,
        quantity: 0,
        estimatedCost: 0,
        reasonCounts: {},
      };
      pEntry.quantity += qty;
      pEntry.estimatedCost += cost;
      if (reason) {
        pEntry.reasonCounts[reason] = (pEntry.reasonCounts[reason] || 0) + qty;
      }
      productMap.set(item.productId, pEntry);
    }

    const byReason = Array.from(reasonMap.values())
      .map((r) => ({
        reason: r.reason,
        label: REASON_LABELS[r.reason] || r.reason,
        icon: REASON_ICONS[r.reason] || "⚠️",
        quantity: Number(r.quantity.toFixed(2)),
        estimatedCost: Number(r.estimatedCost.toFixed(2)),
        percentage:
          estimatedLossCost > 0
            ? Number(((r.estimatedCost / estimatedLossCost) * 100).toFixed(1))
            : 0,
      }))
      .sort((a, b) => b.estimatedCost - a.estimatedCost);

    const topWastedProducts = Array.from(productMap.values())
      .map((p) => {
        let mainReasonKey = "";
        let maxCount = 0;
        Object.entries(p.reasonCounts).forEach(([k, count]) => {
          if (count > maxCount) {
            maxCount = count;
            mainReasonKey = k;
          }
        });

        return {
          productId: p.productId,
          productName: p.productName,
          unit: p.unit,
          quantity: Number(p.quantity.toFixed(2)),
          estimatedCost: Number(p.estimatedCost.toFixed(2)),
          mainReason: REASON_LABELS[mainReasonKey] || "Geral",
        };
      })
      .sort((a, b) => b.estimatedCost - a.estimatedCost)
      .slice(0, 10);

    return {
      totalQuantity: Number(totalQuantity.toFixed(2)),
      estimatedLossCost: Number(estimatedLossCost.toFixed(2)),
      byReason,
      topWastedProducts,
    };
  }

  async reserveStock(
    productId: string,
    quantity: number,
    orderId: string
  ): Promise<void> {
    await this.prisma.ledgerEntry.create({
      data: {
        productId: productId,
        quantity: -Number(quantity),
        type: LedgerOperationType.RESERVE,
        orderId: orderId,
      },
    });
  }

  async releaseStock(
    productId: string,
    quantity: number,
    orderId: string
  ): Promise<void> {
    await this.prisma.ledgerEntry.create({
      data: {
        productId: productId,
        quantity: Number(quantity),
        type: LedgerOperationType.RELEASE,
        orderId: orderId,
      },
    });
  }

  async recordSale(
    productId: string,
    quantity: number,
    orderId: string
  ): Promise<void> {
    await this.prisma.ledgerEntry.create({
      data: {
        productId: productId,
        quantity: -Number(quantity),
        type: LedgerOperationType.SALE,
        orderId: orderId,
      },
    });
  }

  async getCurrentStock(productId: string): Promise<number> {
    const result = await this.prisma.ledgerEntry.aggregate({
      where: { productId },
      _sum: { quantity: true },
    });
    return Number(result._sum.quantity || 0);
  }

  async getStockSnapshot() {
    const [products, aggregates] = await Promise.all([
      this.prisma.product.findMany(),
      this.prisma.ledgerEntry.groupBy({
        by: ["productId"],
        _sum: { quantity: true },
      }),
    ]);

    const stockMap = new Map<string, number>();
    for (const row of aggregates) {
      stockMap.set(row.productId, Number(row._sum.quantity || 0));
    }

    return products.map((product) => {
      const stock = stockMap.get(product.id) ?? 0;
      const warnings: string[] = [];

      if (stock < 0) {
        warnings.push(`Estoque negativo: ${stock}`);
      }

      return {
        productId: product.id,
        productName: product.name,
        currentStock: stock,
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    });
  }
}
