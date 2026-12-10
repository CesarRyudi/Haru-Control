import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  areProductUnitsCompatible,
  calculateRecursiveBomCost,
  convertProductQuantity,
  convertQuantity,
  CostableProduct,
  getParentRecipeBatchFactor,
  getUnitDimension,
  normalizeUnit,
} from "@haru-control/utils";
import { RecipeDetailsResponse } from "@haru-control/types";

@Injectable()
export class ProductsService {
  constructor(private prisma: PrismaService) {}

  private async wouldCreateCycle(parentId: string, candidateChildId: string): Promise<boolean> {
    if (parentId === candidateChildId) {
      return true;
    }

    const allEdges =
      (await this.prisma.recipeItem.findMany({
        select: { parentId: true, childId: true },
      })) || [];

    const adjacency = new Map<string, string[]>();
    for (const edge of allEdges) {
      const list = adjacency.get(edge.parentId) || [];
      list.push(edge.childId);
      adjacency.set(edge.parentId, list);
    }

    // Verifica se conseguimos alcançar parentId partindo de candidateChildId
    const visited = new Set<string>();
    const queue: string[] = [candidateChildId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === parentId) {
        return true;
      }
      if (visited.has(current)) continue;
      visited.add(current);

      const neighbors = adjacency.get(current) || [];
      for (const next of neighbors) {
        if (!visited.has(next)) {
          queue.push(next);
        }
      }
    }

    return false;
  }

  async create(data: Prisma.ProductUncheckedCreateInput) {
    const yieldNum = data.recipeYield != null && Number(data.recipeYield) > 0 ? Number(data.recipeYield) : null;
    const yieldUnit = yieldNum && data.recipeYieldUnit ? normalizeUnit(String(data.recipeYieldUnit)) : null;

    return this.prisma.product.create({
      data: {
        name: data.name,
        unit: data.unit,
        price: data.price,
        recipeYield: yieldNum,
        recipeYieldUnit: yieldUnit,
        categoryId: data.categoryId,
        subcategoryId: data.subcategoryId,
        isSellable: data.isSellable,
        isPurchasable: data.isPurchasable,
        description: data.description,
      },
      include: {
        category: true,
        subcategory: true,
        _count: {
          select: { recipeItems: true, usedIn: true },
        },
      },
    });
  }

  async findAll(filter?: { isSellable?: boolean; isPurchasable?: boolean }) {
    const where: Prisma.ProductWhereInput = {};
    if (filter?.isSellable !== undefined) {
      where.isSellable = filter.isSellable;
    }
    if (filter?.isPurchasable !== undefined) {
      where.isPurchasable = filter.isPurchasable;
    }

    return this.prisma.product.findMany({
      where,
      include: {
        category: true,
        subcategory: true,
        _count: {
          select: { recipeItems: true, usedIn: true },
        },
      },
      orderBy: { name: "asc" },
    });
  }

  async findOne(id: string) {
    return this.prisma.product.findUnique({
      where: { id },
      include: {
        category: true,
        subcategory: true,
        _count: {
          select: { recipeItems: true, usedIn: true },
        },
      },
    });
  }

  async update(id: string, data: Prisma.ProductUncheckedUpdateInput) {
    const updateData: Prisma.ProductUncheckedUpdateInput = { ...data };
    if (data.recipeYield !== undefined) {
      const yieldNum = data.recipeYield != null && Number(data.recipeYield) > 0 ? Number(data.recipeYield) : null;
      updateData.recipeYield = yieldNum;
      if (!yieldNum) {
        updateData.recipeYieldUnit = null;
      } else if (data.recipeYieldUnit) {
        updateData.recipeYieldUnit = normalizeUnit(String(data.recipeYieldUnit));
      }
    } else if (data.recipeYieldUnit !== undefined) {
      updateData.recipeYieldUnit = data.recipeYieldUnit ? normalizeUnit(String(data.recipeYieldUnit)) : null;
    }

    // Validação de integridade: não permitir alterar unidade/rendimento se quebrar receitas onde este produto é ingrediente
    const isChangingUnits =
      data.unit !== undefined ||
      data.recipeYield !== undefined ||
      data.recipeYieldUnit !== undefined;

    if (isChangingUnits) {
      const existing = await this.prisma.product.findUnique({
        where: { id },
        include: {
          usedIn: {
            include: {
              parent: { select: { id: true, name: true } },
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException("Produto não encontrado.");
      }

      if (existing.usedIn && existing.usedIn.length > 0) {
        const candidateProduct = {
          unit:
            typeof updateData.unit === "string" ? updateData.unit : existing.unit,
          recipeYield:
            updateData.recipeYield !== undefined
              ? (updateData.recipeYield as number | null)
              : existing.recipeYield != null
              ? Number(existing.recipeYield)
              : null,
          recipeYieldUnit:
            updateData.recipeYieldUnit !== undefined
              ? (updateData.recipeYieldUnit as string | null)
              : existing.recipeYieldUnit,
        };

        const brokenParents = existing.usedIn
          .filter((usage) => !areProductUnitsCompatible(usage.unit, candidateProduct))
          .map((usage) => `${usage.parent.name} (${usage.unit})`);

        if (brokenParents.length > 0) {
          throw new BadRequestException(
            `Não é possível alterar a unidade/rendimento de '${existing.name}' porque ela deixaria incompatíveis as receitas: ${brokenParents.join(", ")}. Ajuste essas receitas antes.`
          );
        }
      }
    }

    return this.prisma.product.update({
      where: { id },
      data: updateData,
      include: {
        category: true,
        subcategory: true,
        _count: {
          select: { recipeItems: true, usedIn: true },
        },
      },
    });
  }

  async remove(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        usedIn: {
          include: {
            parent: { select: { name: true } },
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException("Produto não encontrado.");
    }

    if (product.usedIn && product.usedIn.length > 0) {
      const parentNames = product.usedIn.map((u) => u.parent.name).join(", ");
      throw new BadRequestException(
        `Não é possível excluir '${product.name}' porque ele é usado como ingrediente nas receitas: ${parentNames}. Remova-o dessas receitas primeiro.`
      );
    }

    try {
      return await this.prisma.product.delete({
        where: { id },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new BadRequestException(
          `Não é possível excluir '${product.name}' porque já existem pedidos ou movimentações de estoque vinculados a ele.`
        );
      }
      throw error;
    }
  }

  async getRecipe(id: string) {
    return this.prisma.recipeItem.findMany({
      where: { parentId: id },
      include: { child: true },
    });
  }

  async getRecipeDetails(id: string): Promise<RecipeDetailsResponse> {
    const target = await this.prisma.product.findUnique({
      where: { id },
      include: {
        recipeItems: {
          include: { child: true },
        },
        usedIn: {
          include: {
            parent: { select: { id: true, name: true, unit: true } },
          },
        },
      },
    });

    if (!target) {
      throw new NotFoundException("Produto não encontrado.");
    }

    // Carrega todos os produtos com suas receitas para cálculo recursivo de CMV
    const allProducts = await this.prisma.product.findMany({
      include: {
        recipeItems: {
          include: { child: true },
        },
      },
    });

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

    const targetCostable = productsMap.get(id);
    const bomCost = targetCostable
      ? calculateRecursiveBomCost(targetCostable, productsMap)
      : {
          unitCost: Number(target.price || 0),
          batchCost: Number(target.price || 0),
          batchFactor: getParentRecipeBatchFactor(target),
          usedRecipe: false,
          hasZeroPriceIngredients: false,
        };

    let totalWeightGrams = 0;
    const items = target.recipeItems.map((item) => {
      const itemUnit = item.unit || item.child.unit || "un";
      if (getUnitDimension(itemUnit) === "mass") {
        try {
          totalWeightGrams += convertQuantity(Number(item.quantity), itemUnit, "g");
        } catch {
          // ignora se incompatível
        }
      } else if (
        item.child.recipeYield != null &&
        Number(item.child.recipeYield) > 0 &&
        item.child.recipeYieldUnit &&
        getUnitDimension(item.child.recipeYieldUnit) === "mass"
      ) {
        try {
          const singleGrams = convertQuantity(
            Number(item.child.recipeYield),
            item.child.recipeYieldUnit,
            "g"
          );
          totalWeightGrams += Number(item.quantity) * singleGrams;
        } catch {
          // ignora
        }
      }

      const childCostable = productsMap.get(item.childId);
      const childCostInfo = childCostable
        ? calculateRecursiveBomCost(childCostable, productsMap, new Set([id]))
        : { unitCost: Number(item.child.price || 0) };

      let childQtyInStockUnit = Number(item.quantity);
      try {
        childQtyInStockUnit = convertProductQuantity(
          Number(item.quantity),
          itemUnit,
          item.child
        );
      } catch {
        childQtyInStockUnit = Number(item.quantity);
      }

      const estimatedCost = Number((childCostInfo.unitCost * childQtyInStockUnit).toFixed(2));

      return {
        id: item.id,
        childId: item.childId,
        quantity: Number(item.quantity),
        unit: item.unit,
        child: {
          ...item.child,
          price: Number(item.child.price),
          recipeYield: item.child.recipeYield != null ? Number(item.child.recipeYield) : null,
        },
        estimatedCost,
      };
    });

    const sellingPrice = Number(target.price || 0);
    const unitCostRounded = Number(bomCost.unitCost.toFixed(2));
    const batchCostRounded = Number(bomCost.batchCost.toFixed(2));
    const marginAmount = Number((sellingPrice - unitCostRounded).toFixed(2));
    const marginPercent =
      sellingPrice > 0 && bomCost.usedRecipe
        ? Number(((marginAmount / sellingPrice) * 100).toFixed(1))
        : null;

    return {
      items,
      usedIn: target.usedIn.map((u) => ({
        id: u.id,
        parentId: u.parent.id,
        parentName: u.parent.name,
        parentUnit: u.parent.unit,
        quantity: Number(u.quantity),
        unit: u.unit,
      })),
      batchFactor: bomCost.batchFactor,
      totalWeightGrams: Math.round(totalWeightGrams * 100) / 100,
      costSummary: {
        batchCost: bomCost.usedRecipe ? batchCostRounded : 0,
        unitCost: bomCost.usedRecipe ? unitCostRounded : 0,
        sellingPrice,
        marginAmount: bomCost.usedRecipe ? marginAmount : 0,
        marginPercent,
        hasZeroPriceIngredients: bomCost.hasZeroPriceIngredients,
      },
    };
  }

  async addRecipeItem(id: string, data: { childId: string; quantity: number; unit?: string }) {
    const qty = Number(data.quantity);
    if (isNaN(qty) || qty <= 0) {
      throw new BadRequestException("A quantidade deve ser maior que zero.");
    }

    if (id === data.childId) {
      throw new BadRequestException("Um produto não pode ser ingrediente dele mesmo.");
    }

    const child = await this.prisma.product.findUnique({
      where: { id: data.childId },
      select: { name: true, unit: true, recipeYield: true, recipeYieldUnit: true },
    });

    if (!child) {
      throw new BadRequestException("Insumo / Ingrediente não encontrado.");
    }

    if (await this.wouldCreateCycle(id, data.childId)) {
      throw new BadRequestException(
        `Referência circular detectada: adicionar '${child.name}' criaria um ciclo infinito entre receitas.`
      );
    }

    const defaultUnit =
      child.recipeYield && Number(child.recipeYield) > 0 && child.recipeYieldUnit
        ? normalizeUnit(child.recipeYieldUnit)
        : normalizeUnit(child.unit);
    const unit = data.unit ? normalizeUnit(data.unit) : defaultUnit;

    if (!areProductUnitsCompatible(unit, child)) {
      const yieldHint =
        child.recipeYield && child.recipeYieldUnit
          ? ` (ou ${child.recipeYield} ${child.recipeYieldUnit})`
          : "";
      throw new BadRequestException(
        `Incompatibilidade de unidades: Não é possível usar '${data.unit || unit}' para o insumo '${child.name}', que está cadastrado em '${child.unit}'${yieldHint}.`
      );
    }

    const existing = await this.prisma.recipeItem.findUnique({
      where: {
        parentId_childId: {
          parentId: id,
          childId: data.childId,
        },
      },
    });

    if (existing) {
      throw new BadRequestException(
        `O ingrediente '${child.name}' já está na receita. Toque nele na lista para editar a quantidade.`
      );
    }

    return this.prisma.recipeItem.create({
      data: {
        parentId: id,
        childId: data.childId,
        quantity: qty,
        unit,
      },
      include: { child: true },
    });
  }

  async updateRecipeItem(
    parentId: string,
    recipeItemId: string,
    data: { childId?: string; quantity?: number; unit?: string }
  ) {
    if (data.quantity !== undefined) {
      const qty = Number(data.quantity);
      if (isNaN(qty) || qty <= 0) {
        throw new BadRequestException("A quantidade deve ser maior que zero.");
      }
    }

    const existing = await this.prisma.recipeItem.findUnique({
      where: { id: recipeItemId },
    });

    if (!existing || existing.parentId !== parentId) {
      throw new NotFoundException("Item da receita não encontrado.");
    }

    const targetChildId = data.childId || existing.childId;
    if (parentId === targetChildId) {
      throw new BadRequestException("Um produto não pode ser ingrediente dele mesmo.");
    }

    const child = await this.prisma.product.findUnique({
      where: { id: targetChildId },
      select: { name: true, unit: true, recipeYield: true, recipeYieldUnit: true },
    });

    if (!child) {
      throw new BadRequestException("Insumo / Ingrediente não encontrado.");
    }

    if (data.childId && data.childId !== existing.childId) {
      if (await this.wouldCreateCycle(parentId, targetChildId)) {
        throw new BadRequestException(
          `Referência circular detectada: usar '${child.name}' criaria um ciclo infinito entre receitas.`
        );
      }
    }

    const unit = data.unit ? normalizeUnit(data.unit) : existing.unit || normalizeUnit(child.unit);

    if (!areProductUnitsCompatible(unit, child)) {
      const yieldHint =
        child.recipeYield && child.recipeYieldUnit
          ? ` (ou ${child.recipeYield} ${child.recipeYieldUnit})`
          : "";
      throw new BadRequestException(
        `Incompatibilidade de unidades: Não é possível usar '${data.unit || unit}' para o insumo '${child.name}', que está cadastrado em '${child.unit}'${yieldHint}.`
      );
    }

    if (data.childId && data.childId !== existing.childId) {
      const duplicate = await this.prisma.recipeItem.findUnique({
        where: {
          parentId_childId: {
            parentId,
            childId: data.childId,
          },
        },
      });
      if (duplicate) {
        throw new BadRequestException(
          `O ingrediente '${child.name}' já está na receita.`
        );
      }
    }

    return this.prisma.recipeItem.update({
      where: { id: recipeItemId },
      data: {
        childId: targetChildId,
        quantity: data.quantity !== undefined ? Number(data.quantity) : existing.quantity,
        unit,
      },
      include: { child: true },
    });
  }

  async copyRecipe(
    targetProductId: string,
    sourceProductId: string,
    mode: "merge" | "replace" = "merge"
  ): Promise<{ copiedCount: number; skippedCount: number }> {
    if (targetProductId === sourceProductId) {
      throw new BadRequestException("Selecione outro produto para copiar a receita.");
    }

    const [target, sourceItems] = await Promise.all([
      this.prisma.product.findUnique({ where: { id: targetProductId } }),
      this.prisma.recipeItem.findMany({
        where: { parentId: sourceProductId },
        include: { child: true },
      }),
    ]);

    if (!target) {
      throw new NotFoundException("Produto de destino não encontrado.");
    }

    if (sourceItems.length === 0) {
      throw new BadRequestException("O produto de origem não possui ingredientes cadastrados.");
    }

    // Valida cada item para evitar ciclos ou auto-referência
    for (const item of sourceItems) {
      if (item.childId === targetProductId) {
        throw new BadRequestException(
          `Não é possível copiar: a receita de origem usa '${target.name}' como ingrediente.`
        );
      }
      if (await this.wouldCreateCycle(targetProductId, item.childId)) {
        throw new BadRequestException(
          `Referência circular detectada ao copiar o ingrediente '${item.child.name}'.`
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      let existingChildIds = new Set<string>();

      if (mode === "replace") {
        await tx.recipeItem.deleteMany({ where: { parentId: targetProductId } });
      } else {
        const existingItems = await tx.recipeItem.findMany({
          where: { parentId: targetProductId },
          select: { childId: true },
        });
        existingChildIds = new Set(existingItems.map((e) => e.childId));
      }

      let copiedCount = 0;
      let skippedCount = 0;

      for (const item of sourceItems) {
        if (existingChildIds.has(item.childId)) {
          skippedCount++;
          continue;
        }
        await tx.recipeItem.create({
          data: {
            parentId: targetProductId,
            childId: item.childId,
            quantity: Number(item.quantity),
            unit: item.unit,
          },
        });
        copiedCount++;
      }

      return { copiedCount, skippedCount };
    });
  }

  async removeRecipeItem(id: string, recipeItemId: string) {
    const existing = await this.prisma.recipeItem.findUnique({
      where: { id: recipeItemId },
    });

    if (!existing || existing.parentId !== id) {
      throw new NotFoundException("Item da receita não encontrado.");
    }

    return this.prisma.recipeItem.delete({
      where: { id: recipeItemId },
    });
  }
}
