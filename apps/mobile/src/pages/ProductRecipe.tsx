import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Copy,
  Scale,
  Pencil,
  Trash2,
  Search,
  Link2,
  AlertTriangle,
  BookOpen,
} from "lucide-react";
import api from "../services/api";
import { FloatingActionButton, NumberInput, Toast } from "@haru-control/ui";
import {
  formatCurrency,
  formatProductYieldBadge,
  getCompatibleUnitsForProduct,
  convertProductQuantity,
  convertQuantity,
  normalizeUnit,
  getUnitDimension,
  getRecommendedStepForUnit,
  getParentRecipeBatchFactor,
} from "@haru-control/utils";
import { Product, RecipeDetailsResponse, RecipeUsedInItem } from "@haru-control/types";
import "./Products.css";

interface RecipeItemView {
  id: string;
  childId: string;
  quantity: number;
  unit: string;
  child: Product;
  estimatedCost?: number;
}

const YIELD_UNITS = [
  { value: "g", label: "g (gramas)" },
  { value: "kg", label: "kg (quilogramas)" },
  { value: "ml", label: "ml (mililitros)" },
  { value: "L", label: "L (litros)" },
  { value: "un", label: "un (unidades)" },
];

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string | string[] } } }).response;
    const msg = resp?.data?.message;
    if (Array.isArray(msg)) return msg.join(" • ");
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}

export default function ProductRecipe() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Product | null>(null);
  const [recipe, setRecipe] = useState<RecipeItemView[]>([]);
  const [usedIn, setUsedIn] = useState<RecipeUsedInItem[]>([]);
  const [costSummary, setCostSummary] = useState<RecipeDetailsResponse["costSummary"] | null>(null);
  const [serverTotalWeightGrams, setServerTotalWeightGrams] = useState<number>(0);
  const [availableProducts, setAvailableProducts] = useState<Product[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecipeItemView | null>(null);
  const [ingredientSearch, setIngredientSearch] = useState("");
  const [keepAdding, setKeepAdding] = useState(false);
  const [formData, setFormData] = useState({ childId: "", quantity: 1, unit: "un" });

  const [isYieldModalOpen, setIsYieldModalOpen] = useState(false);
  const [yieldFormData, setYieldFormData] = useState({
    recipeYield: 0,
    recipeYieldUnit: "g",
  });

  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [copySourceId, setCopySourceId] = useState("");
  const [copyMode, setCopyMode] = useState<"merge" | "replace">("merge");
  const [copyLoading, setCopyLoading] = useState(false);

  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  useEffect(() => {
    loadData();
  }, [id]);

  const loadData = async () => {
    if (!id) return;
    try {
      const [productRes, detailsRes, allProductsRes] = await Promise.all([
        api.get(`/products/${id}`),
        api.get<RecipeDetailsResponse>(`/products/${id}/recipe/details`),
        api.get<Product[]>(`/products`),
      ]);
      setProduct(productRes.data);
      setRecipe(detailsRes.data?.items || []);
      setUsedIn(detailsRes.data?.usedIn || []);
      setCostSummary(detailsRes.data?.costSummary || null);
      setServerTotalWeightGrams(Number(detailsRes.data?.totalWeightGrams || 0));

      const eligibleProducts = (allProductsRes.data || [])
        .filter((p: Product) => p.id !== id)
        .sort((a: Product, b: Product) => a.name.localeCompare(b.name));
      setAvailableProducts(eligibleProducts);
    } catch (error) {
      console.error("Erro ao carregar dados:", error);
      setToast({ message: "Erro ao carregar receita.", type: "error" });
    }
  };

  // Usa o peso recursivo calculado pela API (cobre sub-receitas em 4 níveis como Cookie -> Congelado -> Recheio/Massa)
  const calculatedRecipeWeightGrams = useMemo(() => {
    if (serverTotalWeightGrams > 0) {
      return Math.round(serverTotalWeightGrams * 100) / 100;
    }
    let totalGrams = 0;
    for (const item of recipe) {
      const itemUnit = item.unit || item.child?.unit || "un";
      if (getUnitDimension(itemUnit) === "mass") {
        try {
          totalGrams += convertQuantity(Number(item.quantity), itemUnit, "g");
        } catch {
          // ignora se incompatível
        }
      } else if (
        item.child?.recipeYield &&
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
          totalGrams += Number(item.quantity) * singleGrams;
        } catch {
          // ignora
        }
      }
    }
    return Math.round(totalGrams * 100) / 100;
  }, [recipe, serverTotalWeightGrams]);

  const filteredAvailableProducts = useMemo(() => {
    const q = ingredientSearch.trim().toLowerCase();
    if (!q) return availableProducts;
    return availableProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.category?.name || "").toLowerCase().includes(q) ||
        (p.subcategory?.name || "").toLowerCase().includes(q)
    );
  }, [availableProducts, ingredientSearch]);

  const groupedAvailableProducts = useMemo(() => {
    const groups: Record<string, Product[]> = {};
    filteredAvailableProducts.forEach((p) => {
      let groupName = p.category?.name || "Sem Categoria";
      if (p.subcategory?.name) {
        groupName += ` > ${p.subcategory.name}`;
      }
      if (!groups[groupName]) groups[groupName] = [];
      groups[groupName].push(p);
    });
    return groups;
  }, [filteredAvailableProducts]);

  const copySourceCandidates = useMemo(
    () => availableProducts.filter((p) => (p._count?.recipeItems ?? 0) > 0),
    [availableProducts]
  );

  const getDefaultUnitForChild = (child?: Product) => {
    if (!child) return "un";
    if (child.recipeYield && Number(child.recipeYield) > 0 && child.recipeYieldUnit) {
      return normalizeUnit(child.recipeYieldUnit);
    }
    return normalizeUnit(child.unit);
  };

  const handleOpenAddModal = () => {
    setEditingItem(null);
    setIngredientSearch("");
    const existingIds = new Set(recipe.map((r) => r.childId));
    const firstProduct =
      availableProducts.find((p) => !existingIds.has(p.id)) || availableProducts[0];
    const defaultUnit = getDefaultUnitForChild(firstProduct);
    const defaultQty = defaultUnit === "g" || defaultUnit === "ml" ? 60 : 1;
    setFormData({
      childId: firstProduct?.id || "",
      quantity: defaultQty,
      unit: defaultUnit,
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (item: RecipeItemView) => {
    setEditingItem(item);
    setIngredientSearch("");
    const child = availableProducts.find((p) => p.id === item.childId) || item.child;
    const currentUnit = normalizeUnit(item.unit || child?.unit || "un");
    setFormData({
      childId: item.childId,
      quantity: Number(item.quantity),
      unit: currentUnit,
    });
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingItem(null);
    setIngredientSearch("");
  };

  const handleIngredientChange = (childId: string) => {
    const selected = availableProducts.find((p) => p.id === childId);
    const defaultUnit = getDefaultUnitForChild(selected);
    const defaultQty = defaultUnit === "g" || defaultUnit === "ml" ? 60 : 1;
    setFormData((prev) => ({
      ...prev,
      childId,
      unit: defaultUnit,
      quantity: prev.quantity === 1 && defaultQty === 60 ? 60 : prev.quantity,
    }));
  };

  const availableProductsMap = useMemo(
    () => new Map(availableProducts.map((p) => [p.id, p])),
    [availableProducts]
  );

  const selectedChildProduct =
    availableProductsMap.get(formData.childId) || editingItem?.child;
  const compatibleUnits = getCompatibleUnitsForProduct(selectedChildProduct);
  const currentStep = getRecommendedStepForUnit(formData.unit);
  const parentBatchFactor = getParentRecipeBatchFactor(product);
  const hasCustomYield =
    product?.recipeYield != null &&
    Number(product.recipeYield) > 0 &&
    Boolean(product?.recipeYieldUnit);
  const showYieldBanner =
    hasCustomYield ||
    (!product?.isSellable &&
      !product?.isPurchasable &&
      (recipe.length === 0 || getUnitDimension(product?.unit) === "mass"));

  const impactScopeLabel =
    hasCustomYield && parentBatchFactor > 1
      ? `por receita (${Number(product?.recipeYield)} ${normalizeUnit(product?.recipeYieldUnit)})`
      : `por 1 ${product?.unit || "un"} produzida`;

  let conversionPreview: { text: string; extraInfo?: string; stockQty: number } | null = null;
  if (selectedChildProduct && formData.quantity > 0) {
    try {
      const stockQty = convertProductQuantity(
        formData.quantity,
        formData.unit,
        selectedChildProduct
      );
      const isDifferent =
        normalizeUnit(formData.unit) !== normalizeUnit(selectedChildProduct.unit);

      let extraInfo: string | undefined;
      const yieldVal = Number(selectedChildProduct.recipeYield || 0);
      if (yieldVal > 0 && selectedChildProduct.recipeYieldUnit && stockQty > 0 && stockQty < 1) {
        const cookiesPerBatch = Number((1 / stockQty).toFixed(1));
        extraInfo = `1 ${selectedChildProduct.unit || "receita"} (${yieldVal}${normalizeUnit(
          selectedChildProduct.recipeYieldUnit
        )}) rende ~${cookiesPerBatch} porções de ${formData.quantity}${formData.unit}`;
      }

      conversionPreview = {
        text: isDifferent
          ? `${formData.quantity} ${formData.unit} = ${Number(stockQty.toFixed(4))} ${selectedChildProduct.unit} no estoque`
          : `${formData.quantity} ${selectedChildProduct.unit} no estoque`,
        extraInfo,
        stockQty,
      };
    } catch {
      conversionPreview = null;
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.childId) {
      setToast({ message: "Selecione um ingrediente.", type: "error" });
      return;
    }
    if (formData.quantity <= 0) {
      setToast({ message: "Informe uma quantidade maior que zero.", type: "error" });
      return;
    }

    try {
      const payload = {
        childId: formData.childId,
        quantity: formData.quantity,
        unit: formData.unit || selectedChildProduct?.unit || "un",
      };

      if (editingItem) {
        await api.patch(`/products/${id}/recipe/${editingItem.id}`, payload);
        setToast({ message: "Ingrediente atualizado com sucesso!", type: "success" });
        await loadData();
        handleCloseModal();
      } else {
        await api.post(`/products/${id}/recipe`, payload);
        setToast({ message: "Ingrediente adicionado à receita!", type: "success" });
        await loadData();
        if (keepAdding) {
          setIngredientSearch("");
          const nextIds = new Set([...recipe.map((r) => r.childId), formData.childId]);
          const nextCandidate = availableProducts.find((p) => !nextIds.has(p.id));
          if (nextCandidate) {
            const nextUnit = getDefaultUnitForChild(nextCandidate);
            setFormData({
              childId: nextCandidate.id,
              quantity: nextUnit === "g" || nextUnit === "ml" ? 60 : 1,
              unit: nextUnit,
            });
          } else {
            handleCloseModal();
          }
        } else {
          handleCloseModal();
        }
      }
    } catch (error) {
      console.error("Erro ao salvar ingrediente:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao salvar ingrediente na receita."),
        type: "error",
      });
    }
  };

  const handleDelete = async (recipeItemId: string) => {
    if (!confirm("Deseja remover este ingrediente da receita?")) return;
    try {
      await api.delete(`/products/${id}/recipe/${recipeItemId}`);
      setToast({ message: "Ingrediente removido da receita.", type: "success" });
      await loadData();
      if (editingItem?.id === recipeItemId) {
        handleCloseModal();
      }
    } catch (error) {
      console.error("Erro ao remover ingrediente:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao remover ingrediente."),
        type: "error",
      });
    }
  };

  const handleOpenYieldModal = () => {
    setYieldFormData({
      recipeYield:
        product?.recipeYield && Number(product.recipeYield) > 0
          ? Number(product.recipeYield)
          : calculatedRecipeWeightGrams > 0
          ? calculatedRecipeWeightGrams
          : 1600,
      recipeYieldUnit: product?.recipeYieldUnit || "g",
    });
    setIsYieldModalOpen(true);
  };

  const handleSaveYield = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    try {
      const validYield =
        yieldFormData.recipeYield > 0 ? Number(yieldFormData.recipeYield) : null;
      await api.patch(`/products/${id}`, {
        recipeYield: validYield,
        recipeYieldUnit: validYield ? yieldFormData.recipeYieldUnit : null,
      });
      setToast({
        message: validYield
          ? `Rendimento definido: ${validYield} ${yieldFormData.recipeYieldUnit}`
          : "Rendimento removido.",
        type: "success",
      });
      setIsYieldModalOpen(false);
      await loadData();
    } catch (error) {
      console.error("Erro ao salvar rendimento:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao salvar rendimento da receita."),
        type: "error",
      });
    }
  };

  const handleClearYield = async () => {
    if (!id) return;
    try {
      await api.patch(`/products/${id}`, {
        recipeYield: null,
        recipeYieldUnit: null,
      });
      setToast({ message: "Rendimento redefinido para o padrão.", type: "success" });
      setIsYieldModalOpen(false);
      await loadData();
    } catch (error) {
      console.error("Erro ao limpar rendimento:", error);
      setToast({
        message: getErrorMessage(error, "Não foi possível remover o rendimento."),
        type: "error",
      });
    }
  };

  const handleOpenCopyModal = () => {
    setCopySourceId(copySourceCandidates[0]?.id || "");
    setCopyMode("merge");
    setIsCopyModalOpen(true);
  };

  const handleCopyRecipeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !copySourceId) return;
    try {
      setCopyLoading(true);
      const res = await api.post(`/products/${id}/recipe/copy`, {
        sourceProductId: copySourceId,
        mode: copyMode,
      });
      const { copiedCount = 0, skippedCount = 0 } = res.data || {};
      const detail =
        skippedCount > 0
          ? `${copiedCount} adicionados (${skippedCount} já existiam).`
          : `${copiedCount} ingredientes copiados!`;
      setToast({ message: `Receita copiada: ${detail}`, type: "success" });
      setIsCopyModalOpen(false);
      await loadData();
    } catch (error) {
      console.error("Erro ao copiar receita:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao copiar receita."),
        type: "error",
      });
    } finally {
      setCopyLoading(false);
    }
  };

  const yieldBadgeText = formatProductYieldBadge(product);

  return (
    <div className="products-page recipe-page">
      <header className="page-header recipe-header">
        <button
          type="button"
          className="recipe-back-btn"
          onClick={() => navigate("/products")}
          aria-label="Voltar para Produtos"
        >
          <ArrowLeft size={20} />
        </button>
        <div style={{ flex: 1 }}>
          <h1 style={{ marginBottom: "2px" }}>Receita / Ficha Técnica</h1>
          <p className="recipe-subtitle">
            {product?.name}{" "}
            {product?.unit ? (
              <span className="recipe-subtitle-unit">(Estoque em {product.unit})</span>
            ) : null}
          </p>
        </div>
      </header>

      {/* Ações diretas de 1 toque */}
      <div className="recipe-quick-actions">
        <button
          type="button"
          className="recipe-action-btn primary"
          onClick={handleOpenAddModal}
        >
          <Plus size={15} />
          <span>Ingrediente</span>
        </button>
        <button
          type="button"
          className="recipe-action-btn"
          onClick={handleOpenCopyModal}
          disabled={copySourceCandidates.length === 0}
          title={
            copySourceCandidates.length === 0
              ? "Cadastre outra receita primeiro para poder copiar"
              : "Copiar ingredientes de outra receita"
          }
        >
          <Copy size={15} />
          <span>Copiar Receita</span>
        </button>
        <button
          type="button"
          className="recipe-action-btn"
          onClick={handleOpenYieldModal}
        >
          <Scale size={15} />
          <span>Rendimento</span>
        </button>
      </div>

      {/* Resumo de CMV, Margem e Peso Total */}
      {recipe.length > 0 && costSummary && (
        <div className="recipe-summary-grid">
          <div className="recipe-metric-card">
            <span className="recipe-metric-label">
              {parentBatchFactor > 1 ? "Custo da Receita" : "Custo (CMV)"}
            </span>
            <strong className="recipe-metric-value">
              {formatCurrency(parentBatchFactor > 1 ? costSummary.batchCost : costSummary.unitCost)}
            </strong>
            {parentBatchFactor > 1 && (
              <span className="recipe-metric-sub">
                {formatCurrency(costSummary.unitCost)} / {product?.unit || "un"}
              </span>
            )}
          </div>

          <div className="recipe-metric-card">
            <span className="recipe-metric-label">Peso dos Itens</span>
            <strong className="recipe-metric-value">
              {calculatedRecipeWeightGrams > 0 ? `${calculatedRecipeWeightGrams} g` : "—"}
            </strong>
            <span className="recipe-metric-sub">
              {recipe.length} {recipe.length === 1 ? "item" : "itens"}
            </span>
          </div>

          {costSummary.sellingPrice > 0 && (
            <div className="recipe-metric-card">
              <span className="recipe-metric-label">Margem Bruta</span>
              <strong
                className={`recipe-metric-value ${
                  costSummary.marginAmount < 0 ? "negative" : "positive"
                }`}
              >
                {formatCurrency(costSummary.marginAmount)}
              </strong>
              <span className="recipe-metric-sub">
                {costSummary.marginPercent != null ? `${costSummary.marginPercent}%` : "—"} (venda{" "}
                {formatCurrency(costSummary.sellingPrice)})
              </span>
            </div>
          )}
        </div>
      )}

      {recipe.length > 0 && costSummary?.hasZeroPriceIngredients && (
        <div className="recipe-zero-price-note">
          <AlertTriangle size={14} />
          <span>
            Algum insumo desta receita está com preço R$ 0,00 — atualize o custo nos insumos para um CMV exato.
          </span>
        </div>
      )}

      {/* Card de Peso / Rendimento da Receita (exibido quando configurado ou relevante para massas/bases) */}
      {showYieldBanner && (
        <div className={`recipe-yield-card ${hasCustomYield ? "configured" : ""}`}>
          <div style={{ flex: 1, minWidth: "200px" }}>
            <div className="recipe-yield-title">
              <Scale size={15} />
              <span>
                {hasCustomYield
                  ? `Peso / Rendimento (${Number(product?.recipeYield)} ${product?.recipeYieldUnit})`
                  : "Peso / Rendimento da Receita"}
              </span>
            </div>
            {hasCustomYield ? (
              <p className="recipe-yield-desc">
                <strong>{yieldBadgeText || `${Number(product?.recipeYield)} ${product?.recipeYieldUnit}`}</strong>
                <span className="recipe-yield-hint">
                  Permite usar este item em gramas/quilos dentro de outras receitas e atalhos rápidos no Estoque.
                </span>
              </p>
            ) : (
              <p className="recipe-yield-desc muted">
                Se este produto for uma <strong>Massa / Base</strong> (ex: 1 massa pesa 1600g) ou uma receita em lote (ex: rende 20 un), defina o rendimento aqui.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleOpenYieldModal}
            className={`recipe-yield-btn ${hasCustomYield ? "outline" : "solid"}`}
          >
            {hasCustomYield ? "Editar Peso" : "Definir Peso (ex: 1600g)"}
          </button>
        </div>
      )}

      {/* Lista de Ingredientes */}
      <div className="products-list">
        {recipe.length === 0 ? (
          <p className="products-empty-msg">
            Nenhum ingrediente adicionado. Toque em "+ Ingrediente" ou copie uma receita existente.
          </p>
        ) : (
          <>
            <p className="recipe-list-hint">
              Toque em qualquer ingrediente para editar quantidade ou unidade:
            </p>
            <div className="products-grid">
              {recipe.map((item) => {
                const recipeUnit = item.unit || item.child?.unit || "un";
                const childStockUnit = item.child?.unit || "un";
                const childMeta = availableProductsMap.get(item.childId);
                const childHasRecipe = (childMeta?._count?.recipeItems ?? 0) > 0;
                const hasConversion =
                  normalizeUnit(recipeUnit) !== normalizeUnit(childStockUnit);
                let convertedDesc = "";
                if (hasConversion && item.child) {
                  try {
                    const converted = convertProductQuantity(
                      Number(item.quantity),
                      recipeUnit,
                      item.child
                    );
                    convertedDesc = `(${Number(converted.toFixed(4))} ${childStockUnit} no estoque)`;
                  } catch {
                    convertedDesc = "";
                  }
                }

                return (
                  <div
                    key={item.id}
                    className="product-card"
                    onClick={() => handleOpenEditModal(item)}
                    style={{ cursor: "pointer" }}
                  >
                    <div
                      className="product-info"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        width: "100%",
                        gap: "8px",
                      }}
                    >
                      <div style={{ textAlign: "left", flex: 1 }}>
                        <h3 style={{ fontSize: "1em", marginBottom: "4px" }}>
                          {item.child?.name}
                        </h3>
                        <p className="recipe-item-qty">
                          {Number(item.quantity)} {recipeUnit}
                          {item.estimatedCost != null && item.estimatedCost > 0 && (
                            <span className="recipe-item-cost">
                              · {formatCurrency(item.estimatedCost)}
                            </span>
                          )}
                        </p>
                        {hasConversion && convertedDesc && (
                          <p className="recipe-item-converted">{convertedDesc}</p>
                        )}
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        {childHasRecipe && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(`/products/${item.childId}/recipe`);
                            }}
                            className="recipe-icon-btn"
                            title={`Abrir sub-receita de ${item.child?.name}`}
                          >
                            <BookOpen size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenEditModal(item);
                          }}
                          className="recipe-icon-btn"
                          title="Editar ingrediente"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(item.id);
                          }}
                          className="recipe-icon-btn danger"
                          title="Remover ingrediente"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Onde este produto é usado (Uso Reverso / usedIn) */}
      {usedIn.length > 0 && (
        <div className="recipe-used-in-card">
          <div className="recipe-used-in-title">
            <Link2 size={15} />
            <span>Usado como ingrediente em ({usedIn.length})</span>
          </div>
          <div className="recipe-used-in-chips">
            {usedIn.map((u) => (
              <button
                key={u.id}
                type="button"
                className="recipe-used-in-chip"
                onClick={() => navigate(`/products/${u.parentId}/recipe`)}
              >
                <strong>{u.parentName}</strong>
                <span>
                  {u.quantity} {u.unit}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Modal de Adicionar / Editar Ingrediente */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>{editingItem ? "Editar Ingrediente" : "Adicionar Ingrediente"}</h2>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Ingrediente / Insumo / Massa</label>
                <div className="recipe-ing-search-wrap">
                  <Search size={14} className="recipe-ing-search-icon" />
                  <input
                    type="text"
                    className="recipe-ing-search-input"
                    placeholder="Filtrar por nome ou categoria..."
                    value={ingredientSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setIngredientSearch(val);
                      const matches = availableProducts.filter(
                        (p) =>
                          p.name.toLowerCase().includes(val.trim().toLowerCase()) ||
                          (p.category?.name || "").toLowerCase().includes(val.trim().toLowerCase())
                      );
                      if (matches.length > 0 && !matches.some((m) => m.id === formData.childId)) {
                        handleIngredientChange(matches[0].id);
                      }
                    }}
                  />
                </div>
                {ingredientSearch.trim() && filteredAvailableProducts.length > 0 && (
                  <div className="recipe-quick-matches">
                    {filteredAvailableProducts.slice(0, 6).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`recipe-match-pill ${formData.childId === p.id ? "active" : ""}`}
                        onClick={() => handleIngredientChange(p.id)}
                      >
                        {p.name} ({p.unit || "un"})
                      </button>
                    ))}
                  </div>
                )}
                <select
                  value={formData.childId}
                  onChange={(e) => handleIngredientChange(e.target.value)}
                  className="form-select"
                  required
                >
                  <option value="" disabled>
                    Selecione...
                  </option>
                  {Object.entries(groupedAvailableProducts).map(([groupName, groupItems]) => (
                    <optgroup key={groupName} label={groupName}>
                      {groupItems.map((p) => {
                        const badge = formatProductYieldBadge(p);
                        const yieldLabel = badge ? ` • ${badge}` : "";
                        return (
                          <option key={p.id} value={p.id}>
                            {p.name} (Estoque em {p.unit || "un"}
                            {yieldLabel})
                          </option>
                        );
                      })}
                    </optgroup>
                  ))}
                </select>
              </div>

              {selectedChildProduct &&
                normalizeUnit(selectedChildProduct.unit) === "un" &&
                !selectedChildProduct.isPurchasable &&
                (!selectedChildProduct.recipeYield ||
                  Number(selectedChildProduct.recipeYield) <= 0) && (
                  <div className="recipe-yield-warning-box">
                    <span>
                      Usando <strong>{selectedChildProduct.name}</strong> em <code>un</code>. Só defina peso lá se for uma massa em lote dosada em gramas.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        handleCloseModal();
                        navigate(`/products/${selectedChildProduct.id}/recipe`);
                      }}
                      className="recipe-yield-warning-btn"
                    >
                      Definir peso
                    </button>
                  </div>
                )}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.2fr 1fr",
                  gap: "12px",
                }}
              >
                <div className="form-group">
                  <label>Quantidade</label>
                  <NumberInput
                    step="any"
                    buttonStep={currentStep}
                    min="0.0001"
                    value={formData.quantity}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        quantity: parseFloat(e.target.value) || 0,
                      })
                    }
                    showButtons
                    required
                  />
                </div>

                <div className="form-group">
                  <label>Unidade</label>
                  <select
                    value={formData.unit}
                    onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                    className="form-select"
                    required
                  >
                    {compatibleUnits.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(formData.unit === "g" || formData.unit === "ml") && (
                <div className="recipe-preset-row">
                  {[30, 50, 60, 80, 100, 150, 200].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFormData((prev) => ({ ...prev, quantity: preset }))}
                      className={`recipe-preset-btn ${formData.quantity === preset ? "active" : ""}`}
                    >
                      {preset}
                      {formData.unit}
                    </button>
                  ))}
                </div>
              )}

              {conversionPreview && (
                <div className="recipe-conversion-preview">
                  <div>
                    <strong>Impacto no estoque:</strong> {conversionPreview.text}{" "}
                    {impactScopeLabel}.
                  </div>
                  {conversionPreview.extraInfo && (
                    <div className="recipe-conversion-extra">{conversionPreview.extraInfo}</div>
                  )}
                </div>
              )}

              {!editingItem && (
                <label className="recipe-keep-adding-label">
                  <input
                    type="checkbox"
                    checked={keepAdding}
                    onChange={(e) => setKeepAdding(e.target.checked)}
                    style={{ width: "auto", margin: 0 }}
                  />
                  <span>Continuar adicionando outros ingredientes sem fechar</span>
                </label>
              )}

              <div style={{ marginTop: "18px" }}>
                {editingItem && (
                  <div style={{ marginBottom: "10px" }}>
                    <button
                      type="button"
                      onClick={() => handleDelete(editingItem.id)}
                      className="btn-danger-outline"
                      style={{ width: "100%" }}
                    >
                      Remover da Receita
                    </button>
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <button type="button" onClick={handleCloseModal} className="btn-secondary">
                    Cancelar
                  </button>
                  <button type="submit" className="btn-primary">
                    {editingItem ? "Salvar Alterações" : "Adicionar"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Copiar Receita */}
      {isCopyModalOpen && (
        <div className="modal-overlay" onClick={() => setIsCopyModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Copiar Receita</h2>
            <p style={{ fontSize: "13px", color: "var(--haru-text-muted)", marginTop: "-6px", marginBottom: "16px" }}>
              Importe ingredientes de outro produto para <strong>{product?.name}</strong> e ajuste apenas o que mudar.
            </p>
            <form onSubmit={handleCopyRecipeSubmit}>
              <div className="form-group">
                <label>Copiar ingredientes de:</label>
                <select
                  className="form-select"
                  value={copySourceId}
                  onChange={(e) => setCopySourceId(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Selecione um produto com receita...
                  </option>
                  {copySourceCandidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p._count?.recipeItems} ingredientes)
                    </option>
                  ))}
                </select>
              </div>

              {recipe.length > 0 && (
                <div className="form-group">
                  <label>Como aplicar na receita atual?</label>
                  <div className="recipe-copy-modes">
                    <label className="recipe-copy-radio">
                      <input
                        type="radio"
                        name="copyMode"
                        checked={copyMode === "merge"}
                        onChange={() => setCopyMode("merge")}
                        style={{ width: "auto", margin: 0 }}
                      />
                      <span>Mesclar (manter os atuais e adicionar novos)</span>
                    </label>
                    <label className="recipe-copy-radio">
                      <input
                        type="radio"
                        name="copyMode"
                        checked={copyMode === "replace"}
                        onChange={() => setCopyMode("replace")}
                        style={{ width: "auto", margin: 0 }}
                      />
                      <span>Substituir receita atual inteira</span>
                    </label>
                  </div>
                </div>
              )}

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginTop: "20px" }}>
                <button
                  type="button"
                  onClick={() => setIsCopyModalOpen(false)}
                  className="btn-secondary"
                  disabled={copyLoading}
                >
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={copyLoading || !copySourceId}>
                  {copyLoading ? "Copiando..." : "Copiar Receita"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Peso / Rendimento da Receita */}
      {isYieldModalOpen && (
        <div className="modal-overlay" onClick={() => setIsYieldModalOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Peso / Rendimento da Receita</h2>
            <p style={{ fontSize: "13px", color: "var(--haru-text-muted)", marginTop: "-4px", marginBottom: "16px" }}>
              Informe quanto pesa ou rende <strong>1 receita / unidade</strong> de{" "}
              <strong>{product?.name}</strong> (ex: 1 massa rende 1600g, ou 1 receita rende 20 un).
            </p>
            <form onSubmit={handleSaveYield}>
              <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: "12px" }}>
                <div className="form-group">
                  <label>Peso / Rendimento Total</label>
                  <NumberInput
                    step="any"
                    buttonStep={yieldFormData.recipeYieldUnit === "un" ? 1 : 100}
                    min="0"
                    value={yieldFormData.recipeYield}
                    onChange={(e) =>
                      setYieldFormData({
                        ...yieldFormData,
                        recipeYield: parseFloat(e.target.value) || 0,
                      })
                    }
                    showButtons
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Unidade</label>
                  <select
                    value={yieldFormData.recipeYieldUnit}
                    onChange={(e) =>
                      setYieldFormData({
                        ...yieldFormData,
                        recipeYieldUnit: e.target.value,
                      })
                    }
                    className="form-select"
                  >
                    {YIELD_UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {calculatedRecipeWeightGrams > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setYieldFormData({
                      recipeYield: calculatedRecipeWeightGrams,
                      recipeYieldUnit: "g",
                    })
                  }
                  className="recipe-sum-btn"
                >
                  Usar soma dos ingredientes desta receita ({calculatedRecipeWeightGrams} g)
                </button>
              )}

              <div className="recipe-preset-row">
                {[1000, 1200, 1500, 1600, 2000, 5000].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setYieldFormData({
                        recipeYield: preset,
                        recipeYieldUnit: "g",
                      })
                    }
                    className={`recipe-preset-btn ${
                      yieldFormData.recipeYield === preset && yieldFormData.recipeYieldUnit === "g"
                        ? "active"
                        : ""
                    }`}
                  >
                    {preset}g
                  </button>
                ))}
              </div>

              <div style={{ marginTop: "20px" }}>
                {hasCustomYield && (
                  <div style={{ marginBottom: "10px" }}>
                    <button
                      type="button"
                      onClick={handleClearYield}
                      className="btn-danger-outline"
                      style={{ width: "100%" }}
                    >
                      Remover Peso Equivalente
                    </button>
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => setIsYieldModalOpen(false)}
                    className="btn-secondary"
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="btn-primary">
                    Salvar Rendimento
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <FloatingActionButton
        menuItems={[
          {
            icon: "➕",
            label: "Adicionar Ingrediente",
            onClick: () => handleOpenAddModal(),
          },
          {
            icon: "📋",
            label: "Copiar Receita",
            onClick: () => handleOpenCopyModal(),
          },
          {
            icon: "⚖️",
            label: "Peso / Rendimento da Receita",
            onClick: () => handleOpenYieldModal(),
          },
        ]}
      />

      {toast && (
        <Toast
          message={toast.message}
          type={toast.type}
          onClose={() => setToast(null)}
        />
      )}
    </div>
  );
}
