import { FloatingActionButton, NumberInput, Toast } from "@haru-control/ui";
import {
  formatProductYieldBadge,
  formatStockYieldEquivalence,
  getCompatibleUnitsForProduct,
  convertProductQuantity,
  convertQuantityBetweenUnits,
  getParentRecipeBatchFactor,
  normalizeUnit,
  getUnitDimension,
  getRecommendedStepForUnit,
} from "@haru-control/utils";
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  Flame,
  Megaphone,
  Trash2,
  Search,
  History,
  RotateCcw,
  AlertTriangle,
  Layers,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import api from "../services/api";
import BroadcastMenuModal from "../components/BroadcastMenuModal";
import BakingSuggestionModal from "../components/BakingSuggestionModal";
import "./Stock.css";

import {
  Category,
  Subcategory,
  Product,
  StockLedgerHistoryItem,
} from "@haru-control/types";

interface StockItem {
  productId: string;
  productName: string;
  currentStock: number;
  warnings?: string[];
}

interface ProductRecipeItem {
  id: string;
  childId: string;
  quantity: number;
  unit: string;
  child: Product;
}

type StockQuickFilter = "all" | "negative" | "sellable" | "production" | "purchasable";

const LEDGER_TYPE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  STOCK_IN: { label: "Entrada", badgeClass: "in" },
  MANUFACTURING_PRODUCTION: { label: "Produção", badgeClass: "prod" },
  MANUFACTURING_CONSUMPTION: { label: "Consumo", badgeClass: "cons" },
  STOCK_ADJUSTMENT: { label: "Ajuste", badgeClass: "adj" },
  CORRECTION: { label: "Estorno", badgeClass: "corr" },
  WASTE: { label: "Descarte", badgeClass: "waste" },
  SALE: { label: "Venda", badgeClass: "sale" },
  RESERVE: { label: "Reserva", badgeClass: "res" },
  RELEASE: { label: "Liberação", badgeClass: "rel" },
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === "object" && error !== null && "response" in error) {
    const resp = (error as { response?: { data?: { message?: string | string[] } } }).response;
    const msg = resp?.data?.message;
    if (Array.isArray(msg)) return msg.join(" • ");
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}

export default function Stock() {
  const navigate = useNavigate();
  const [stock, setStock] = useState<StockItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalType, setModalType] = useState<"in" | "adjust">("in");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [newQuantity, setNewQuantity] = useState(0);
  const [entryUnit, setEntryUnit] = useState("un");
  const [selectedRecipeItems, setSelectedRecipeItems] = useState<ProductRecipeItem[]>([]);
  const [loadingRecipePreview, setLoadingRecipePreview] = useState(false);

  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [isBakingModalOpen, setIsBakingModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [ledgerHistory, setLedgerHistory] = useState<StockLedgerHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [historyFilterProductId, setHistoryFilterProductId] = useState("");
  const [expandedHistoryBatches, setExpandedHistoryBatches] = useState<Set<string>>(new Set());

  const [searchTerm, setSearchTerm] = useState("");
  const [activeFilter, setActiveFilter] = useState<StockQuickFilter>("all");
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [stockRes, productsRes, categoriesRes] = await Promise.all([
        api.get("/stock/snapshot"),
        api.get("/products"),
        api.get("/categories"),
      ]);

      const sortedCategories = (categoriesRes.data || []).sort((a: Category, b: Category) => {
        const priceA = a.price != null ? Number(a.price) : Infinity;
        const priceB = b.price != null ? Number(b.price) : Infinity;
        if (priceA !== priceB) return priceA - priceB;
        return a.name.localeCompare(b.name);
      });

      setStock(stockRes.data || []);
      setProducts(productsRes.data || []);
      setCategories(sortedCategories);
    } catch (error) {
      console.error("Erro ao carregar dados de estoque:", error);
      setToast({ message: "Erro ao carregar dados de estoque.", type: "error" });
    }
  };

  const loadStock = async () => {
    try {
      const response = await api.get("/stock/snapshot");
      setStock(response.data || []);
    } catch (error) {
      console.error("Erro ao carregar estoque:", error);
    }
  };

  const loadLedgerHistory = async (filterProdId?: string) => {
    try {
      setLoadingHistory(true);
      const res = await api.get<StockLedgerHistoryItem[]>("/stock/history", {
        params: {
          limit: filterProdId ? 60 : 150,
          ...(filterProdId ? { productId: filterProdId } : {}),
        },
      });
      setLedgerHistory(res.data || []);
    } catch (error) {
      console.error("Erro ao carregar histórico do estoque:", error);
      setToast({ message: "Erro ao carregar histórico de movimentações.", type: "error" });
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleOpenHistoryModal = (productId?: string) => {
    const prodFilter = productId || "";
    setHistoryFilterProductId(prodFilter);
    setExpandedHistoryBatches(new Set());
    setIsHistoryModalOpen(true);
    loadLedgerHistory(prodFilter);
  };

  const toggleHistoryBatch = (batchId: string) => {
    setExpandedHistoryBatches((prev) => {
      const next = new Set(prev);
      if (next.has(batchId)) {
        next.delete(batchId);
      } else {
        next.add(batchId);
      }
      return next;
    });
  };

  const handleReverseEntry = async (entry: StockLedgerHistoryItem) => {
    const isProduction = entry.type === "MANUFACTURING_PRODUCTION";
    const confirmMsg = isProduction
      ? `Estornar a produção de ${entry.quantity} ${entry.productUnit} de "${entry.productName}"? Isso também devolverá os insumos consumidos nesta produção ao estoque.`
      : `Estornar esta movimentação (${entry.quantity > 0 ? "+" : ""}${entry.quantity} ${entry.productUnit}) de "${entry.productName}"?`;

    if (!confirm(confirmMsg)) return;

    try {
      setReversingId(entry.id);
      const res = await api.post(`/stock/ledger/${entry.id}/reverse`);
      const restoredCount = res.data?.restoredIngredientsCount || 0;
      setToast({
        message:
          restoredCount > 0
            ? `Produção estornada e ${restoredCount} insumo(s) devolvido(s) ao estoque!`
            : "Movimentação estornada com sucesso!",
        type: "success",
      });
      await Promise.all([loadStock(), loadLedgerHistory(historyFilterProductId)]);
    } catch (error) {
      console.error("Erro ao estornar movimentação:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao estornar movimentação."),
        type: "error",
      });
    } finally {
      setReversingId(null);
    }
  };

  // Carrega a receita do produto selecionado no modal para preview ao vivo de consumo
  useEffect(() => {
    if (!isModalOpen || modalType !== "in" || !selectedProductId) {
      setSelectedRecipeItems([]);
      return;
    }

    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod || (prod._count?.recipeItems ?? 0) === 0) {
      setSelectedRecipeItems([]);
      return;
    }

    let cancelled = false;
    setLoadingRecipePreview(true);
    api
      .get<ProductRecipeItem[]>(`/products/${selectedProductId}/recipe`)
      .then((res) => {
        if (!cancelled) {
          setSelectedRecipeItems(res.data || []);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedRecipeItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingRecipePreview(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isModalOpen, modalType, selectedProductId, products]);

  const stockQuantityMap = useMemo(() => {
    const map = new Map<string, number>();
    stock.forEach((item) => map.set(item.productId, item.currentStock));
    return map;
  }, [stock]);

  const groupedStock = useMemo(() => {
    const stockMap = new Map<string, StockItem>();
    stock.forEach((item) => stockMap.set(item.productId, item));

    const categoryMap: Record<
      string,
      {
        category?: Category;
        hasSubcategories: boolean;
        subgroups: Record<
          string,
          { id: string; subcategory?: Subcategory; name: string; items: { product: Product; stockItem: StockItem }[] }
        >;
        directItems: { product: Product; stockItem: StockItem }[];
      }
    > = {};

    categories.forEach((cat) => {
      const hasSubs = Boolean(cat.subcategories && cat.subcategories.length > 0);
      const subMap: Record<
        string,
        { id: string; subcategory?: Subcategory; name: string; items: { product: Product; stockItem: StockItem }[] }
      > = {};
      if (hasSubs) {
        cat.subcategories!.forEach((sub) => {
          subMap[sub.id] = { id: sub.id, subcategory: sub, name: sub.name, items: [] };
        });
        subMap["none"] = { id: "none", subcategory: undefined, name: "Outros / Sem Subcategoria", items: [] };
      }
      categoryMap[cat.id] = {
        category: cat,
        hasSubcategories: hasSubs,
        subgroups: subMap,
        directItems: [],
      };
    });

    categoryMap["none"] = {
      category: undefined,
      hasSubcategories: false,
      subgroups: {},
      directItems: [],
    };

    const normalizedSearch = searchTerm.trim().toLowerCase();
    const isFiltered = Boolean(normalizedSearch) || activeFilter !== "all";

    products.forEach((p) => {
      const catId = p.categoryId && categoryMap[p.categoryId] ? p.categoryId : "none";
      const catGroup = categoryMap[catId];
      const sItem = stockMap.get(p.id) || { productId: p.id, productName: p.name, currentStock: 0 };

      if (normalizedSearch && !p.name.toLowerCase().includes(normalizedSearch)) {
        return;
      }
      if (activeFilter === "negative" && sItem.currentStock >= 0) return;
      if (activeFilter === "sellable" && !p.isSellable) return;
      if (activeFilter === "production" && (p.isSellable || p.isPurchasable)) return;
      if (activeFilter === "purchasable" && !p.isPurchasable) return;

      const entry = { product: p, stockItem: sItem };

      if (catGroup.hasSubcategories) {
        const subId = p.subcategoryId && catGroup.subgroups[p.subcategoryId] ? p.subcategoryId : "none";
        catGroup.subgroups[subId].items.push(entry);
      } else {
        catGroup.directItems.push(entry);
      }
    });

    Object.values(categoryMap).forEach((catGroup) => {
      catGroup.directItems.sort((a, b) => a.product.name.localeCompare(b.product.name));
      Object.values(catGroup.subgroups).forEach((sub) => {
        sub.items.sort((a, b) => a.product.name.localeCompare(b.product.name));
      });
    });

    const sortedCatIds = Object.keys(categoryMap)
      .filter((id) => {
        if (id === "none") {
          return categoryMap["none"].directItems.length > 0;
        }
        return true;
      })
      .sort((a, b) => {
        if (a === "none") return 1;
        if (b === "none") return -1;
        const catA = categoryMap[a].category;
        const catB = categoryMap[b].category;
        const priceA = catA?.price != null ? Number(catA.price) : Infinity;
        const priceB = catB?.price != null ? Number(catB.price) : Infinity;
        if (priceA !== priceB) return priceA - priceB;
        return (catA?.name || "").localeCompare(catB?.name || "");
      });

    return sortedCatIds
      .map((id) => {
        const catGroup = categoryMap[id];
        const validSubgroups = Object.values(catGroup.subgroups).filter((sub) => {
          if (!sub.subcategory && sub.items.length === 0) return false;
          if (isFiltered && sub.items.length === 0) return false;
          return true;
        });

        const totalCount = catGroup.hasSubcategories
          ? validSubgroups.reduce((sum, s) => sum + s.items.length, 0)
          : catGroup.directItems.length;

        return {
          id,
          name: catGroup.category?.name || "Sem Categoria",
          category: catGroup.category,
          hasSubcategories: catGroup.hasSubcategories,
          subgroups: validSubgroups,
          directItems: catGroup.directItems,
          totalCount,
        };
      })
      .filter((group) => (isFiltered ? group.totalCount > 0 : true));
  }, [stock, products, categories, searchTerm, activeFilter]);

  const applyDefaultsForMode = (type: "in" | "adjust", prod?: Product, currentStockOverride?: number) => {
    if (type === "adjust") {
      setEntryUnit(normalizeUnit(prod?.unit || "un"));
      const cur =
        currentStockOverride !== undefined
          ? currentStockOverride
          : prod
          ? stock.find((s) => s.productId === prod.id)?.currentStock ?? 0
          : 0;
      setNewQuantity(cur);
    } else {
      const yieldVal = Number(prod?.recipeYield || 0);
      if (yieldVal > 0 && prod?.recipeYieldUnit) {
        setEntryUnit(normalizeUnit(prod.recipeYieldUnit));
        setNewQuantity(yieldVal);
      } else {
        setEntryUnit(normalizeUnit(prod?.unit || "un"));
        setNewQuantity(1);
      }
    }
  };

  const handleOpenModal = (
    type: "in" | "adjust",
    productId?: string,
    currentStock?: number
  ) => {
    setModalType(type);
    setSelectedProductId(productId || "");
    const prod = products.find((p) => p.id === productId);
    applyDefaultsForMode(type, prod, currentStock);
    setIsModalOpen(true);
  };

  const handleSwitchModalMode = (nextType: "in" | "adjust") => {
    if (nextType === modalType) return;
    setModalType(nextType);
    const prod = products.find((p) => p.id === selectedProductId);
    applyDefaultsForMode(nextType, prod);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedProductId("");
    setNewQuantity(0);
    setSelectedRecipeItems([]);
  };

  const handleProductSelectChange = (productId: string) => {
    setSelectedProductId(productId);
    const prod = products.find((p) => p.id === productId);
    applyDefaultsForMode(modalType, prod);
  };

  const handleEntryUnitChange = (newUnit: string) => {
    if (newUnit === entryUnit || !selectedProduct) {
      setEntryUnit(newUnit);
      return;
    }
    try {
      if (newQuantity > 0) {
        const converted = convertQuantityBetweenUnits(
          newQuantity,
          entryUnit,
          newUnit,
          selectedProduct
        );
        setNewQuantity(Number(converted.toFixed(4)));
      }
    } catch (err) {
      console.warn("Could not auto-convert quantity between units:", err);
    }
    setEntryUnit(newUnit);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedProductId) {
      setToast({ message: "Selecione um produto.", type: "error" });
      return;
    }

    try {
      let endpoint = "";
      let payloadQuantity = 0;

      if (modalType === "in") {
        endpoint = "/stock/in";
        const prod = products.find((p) => p.id === selectedProductId);
        payloadQuantity = prod
          ? convertProductQuantity(newQuantity, entryUnit, prod)
          : newQuantity;
      } else {
        endpoint = "/stock/adjust";
        const currentStock =
          stock.find((s) => s.productId === selectedProductId)?.currentStock || 0;
        payloadQuantity = newQuantity - currentStock;
      }

      const res = await api.post(endpoint, {
        productId: selectedProductId,
        quantity: payloadQuantity,
      });

      const warnings: string[] = res.data?.warnings || [];
      if (warnings.length > 0) {
        const extra = warnings.length > 1 ? ` (+${warnings.length - 1} insumo(s) em falta)` : "";
        setToast({
          message: `Estoque atualizado! ${warnings[0]}${extra}`,
          type: "error",
        });
      } else {
        setToast({
          message:
            modalType === "in"
              ? selectedRecipeItems.length > 0
                ? "Produção registrada e insumos baixados!"
                : "Entrada registrada no estoque!"
              : "Estoque ajustado com sucesso!",
          type: "success",
        });
      }

      await loadStock();
      handleCloseModal();
    } catch (error) {
      console.error("Erro ao atualizar estoque:", error);
      setToast({
        message: getErrorMessage(error, "Erro ao atualizar estoque."),
        type: "error",
      });
    }
  };

  const selectedProduct = products.find((p) => p.id === selectedProductId);
  const currentStockForSelected =
    stock.find((s) => s.productId === selectedProductId)?.currentStock ?? 0;
  const compatibleEntryUnits = useMemo(
    () => getCompatibleUnitsForProduct(selectedProduct),
    [selectedProduct]
  );
  const selectedYieldVal = Number(selectedProduct?.recipeYield || 0);
  const selectedYieldUnit = selectedProduct?.recipeYieldUnit
    ? normalizeUnit(selectedProduct.recipeYieldUnit)
    : null;
  const hasSelectedYield = selectedYieldVal > 0 && Boolean(selectedYieldUnit);

  const convertedInStockUnit = useMemo(() => {
    if (!selectedProduct || modalType !== "in") return Number(newQuantity || 0);
    try {
      return convertProductQuantity(Number(newQuantity || 0), entryUnit, selectedProduct);
    } catch {
      return Number(newQuantity || 0);
    }
  }, [selectedProduct, modalType, newQuantity, entryUnit]);

  const predictedStockAfterEntry = Number(
    (Number(currentStockForSelected) + Number(convertedInStockUnit)).toFixed(4)
  );
  const predictedEquivalence = formatStockYieldEquivalence(
    predictedStockAfterEntry,
    selectedProduct
  );

  // Preview ao vivo dos insumos consumidos nesta entrada/produção
  const consumptionPreview = useMemo(() => {
    if (
      modalType !== "in" ||
      !selectedProduct ||
      selectedRecipeItems.length === 0 ||
      convertedInStockUnit <= 0
    ) {
      return [];
    }

    const batchFactor = getParentRecipeBatchFactor(selectedProduct);
    return selectedRecipeItems.map((item) => {
      const recipeUnit = item.unit || item.child.unit || "un";
      let consumedInStockUnit = 0;
      try {
        const single = convertProductQuantity(Number(item.quantity), recipeUnit, item.child);
        consumedInStockUnit = Number(((single / batchFactor) * convertedInStockUnit).toFixed(4));
      } catch {
        consumedInStockUnit = Number(((Number(item.quantity) / batchFactor) * convertedInStockUnit).toFixed(4));
      }

      const currentIngStock = Number((stockQuantityMap.get(item.childId) ?? 0).toFixed(4));
      const projectedIngStock = Number((currentIngStock - consumedInStockUnit).toFixed(4));

      return {
        id: item.id,
        childId: item.childId,
        name: item.child.name,
        stockUnit: item.child.unit || "un",
        consumedInStockUnit,
        currentIngStock,
        projectedIngStock,
        willBeNegative: projectedIngStock < 0,
      };
    });
  }, [modalType, selectedProduct, selectedRecipeItems, convertedInStockUnit, stockQuantityMap]);

  const negativeStockCount = useMemo(
    () => stock.filter((s) => s.currentStock < 0).length,
    [stock]
  );

  const renderStockCard = ({ product, stockItem }: { product: Product; stockItem: StockItem }) => {
    const yieldBadge = formatProductYieldBadge(product);
    const stockEquivalence = formatStockYieldEquivalence(stockItem.currentStock, product);
    const hasRecipe = (product._count?.recipeItems ?? 0) > 0;

    return (
      <div
        key={product.id}
        className={`product-card ${stockItem.currentStock < 0 ? "negative-card" : ""}`}
        onClick={() => handleOpenModal("in", product.id)}
        style={{ cursor: "pointer" }}
      >
        <div className="product-info">
          <h3>{product.name}</h3>
          <p className={`product-stock-qty ${stockItem.currentStock < 0 ? "negative-qty" : ""}`}>
            {stockItem.currentStock}
            <span className="product-unit"> {product.unit || "un"}</span>
            {stockEquivalence && (
              <span className="stock-yield-sub">({stockEquivalence})</span>
            )}
          </p>
          <div className="product-badges stock-badges-row">
            {yieldBadge && (
              <span className="stock-pill stock-pill-yield">{yieldBadge}</span>
            )}
            {hasRecipe && (
              <span className="stock-pill stock-pill-recipe">Receita</span>
            )}
            {stockItem.currentStock < 0 && (
              <span className="stock-pill stock-pill-neg">Negativo</span>
            )}
            {product.isSellable && (
              <span className="stock-pill stock-pill-sell">Venda</span>
            )}
            {!product.isSellable && !product.isPurchasable && (
              <span className="stock-pill stock-pill-prod">Produção</span>
            )}
            {product.isPurchasable && (
              <span className="stock-pill stock-pill-buy">Compra</span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="stock-page">
      <header className="page-header">
        <div className="stock-header-brand">
          <img
            src="/icon.png"
            alt="Haru Cookies"
            className="haru-mascot-avatar haru-mascot-avatar-sm"
          />
          <div>
            <h1>Estoque</h1>
            <span className="stock-header-subtitle">
              Ledger em tempo real · {products.length} itens
            </span>
          </div>
        </div>
        {negativeStockCount > 0 && (
          <span className="stock-alert-pill">
            {negativeStockCount} {negativeStockCount === 1 ? "negativo" : "negativos"}
          </span>
        )}
      </header>

      <div className="stock-quick-actions stock-quick-actions-4">
        <button
          type="button"
          className="stock-quick-btn baking"
          onClick={() => setIsBakingModalOpen(true)}
        >
          <Flame size={15} />
          <span>Fornada</span>
        </button>
        <button
          type="button"
          className="stock-quick-btn"
          onClick={() => setIsBroadcastModalOpen(true)}
        >
          <Megaphone size={15} />
          <span>Cardápio</span>
        </button>
        <button
          type="button"
          className="stock-quick-btn"
          onClick={() => handleOpenHistoryModal()}
        >
          <History size={15} />
          <span>Histórico</span>
        </button>
        <button
          type="button"
          className="stock-quick-btn waste"
          onClick={() => navigate("/orders/new?mode=waste")}
        >
          <Trash2 size={15} />
          <span>Perda</span>
        </button>
      </div>

      <div className="stock-filters-bar">
        <div className="stock-search-wrap">
          <span className="stock-search-icon">
            <Search size={15} />
          </span>
          <input
            type="text"
            className="stock-search-input"
            placeholder="Filtrar produto ou insumo..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="stock-filter-chips">
          {[
            { id: "all", label: "Todos" },
            { id: "negative", label: "Negativos" },
            { id: "sellable", label: "Venda" },
            { id: "production", label: "Produção" },
            { id: "purchasable", label: "Insumos" },
          ].map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={`stock-filter-chip ${activeFilter === chip.id ? "active" : ""}`}
              onClick={() => setActiveFilter(chip.id as StockQuickFilter)}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      <div className="stock-list">
        {products.length === 0 ? (
          <p style={{ textAlign: "center", padding: "40px", color: "#999" }}>
            Nenhum produto cadastrado no estoque.
          </p>
        ) : (
          groupedStock.map((group) => (
            <div key={group.id} className="stock-category-group">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  margin: "24px 0 10px",
                  borderBottom: "2px solid var(--haru-border, #CAE5E6)",
                  paddingBottom: "5px",
                }}
              >
                <h2 className="category-title" style={{ margin: 0, border: "none", padding: 0 }}>
                  {group.name}
                </h2>
              </div>
              {group.totalCount === 0 ? (
                <p style={{ color: "#999", fontSize: "14px", fontStyle: "italic", padding: "8px 0 16px" }}>
                  Nenhum item nesta categoria.
                </p>
              ) : group.hasSubcategories ? (
                group.subgroups.map((subgroup) => (
                  <div key={subgroup.id} className="subcategory-group">
                    <div className="subcategory-header">
                      <h3 className="subcategory-title">{subgroup.name}</h3>
                    </div>
                    {subgroup.items.length === 0 ? (
                      <p style={{ color: "#aaa", fontSize: "13px", fontStyle: "italic", margin: "4px 0 12px" }}>
                        Nenhum item nesta subcategoria.
                      </p>
                    ) : (
                      <div className="products-grid stock-products-grid">
                        {subgroup.items.map(renderStockCard)}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="products-grid stock-products-grid">
                  {group.directItems.map(renderStockCard)}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Modal de Entrada / Produção e Ajuste */}
      {isModalOpen && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>
              {modalType === "in" ? "Entrada de Estoque" : "Ajustar Estoque"}
            </h2>

            {/* Abas claras no topo: Entrada/Produção vs Ajuste/Balanço */}
            <div className="stock-modal-tabs">
              <button
                type="button"
                className={`stock-modal-tab ${modalType === "in" ? "active" : ""}`}
                onClick={() => handleSwitchModalMode("in")}
              >
                Entrada / Produção
              </button>
              <button
                type="button"
                className={`stock-modal-tab ${modalType === "adjust" ? "active" : ""}`}
                onClick={() => handleSwitchModalMode("adjust")}
              >
                Ajuste de Saldo
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Produto</label>
                <select
                  value={selectedProductId}
                  onChange={(e) => handleProductSelectChange(e.target.value)}
                  className="form-select"
                  required
                >
                  <option value="">Selecione um produto...</option>
                  {products.map((p) => {
                    const s = stock.find((item) => item.productId === p.id);
                    const cur = s ? s.currentStock : 0;
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} (Atual: {cur} {p.unit || "un"})
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedProduct && (
                <div className="stock-current-bar">
                  <span className="stock-current-label">Estoque atual:</span>
                  <span
                    className={`stock-current-value ${
                      currentStockForSelected < 0 ? "negative" : ""
                    }`}
                  >
                    {currentStockForSelected} {selectedProduct.unit || "un"}
                  </span>
                </div>
              )}

              {modalType === "in" && hasSelectedYield && selectedYieldUnit && (
                <div className="yield-preset-box">
                  <div className="yield-preset-header">
                    <span className="yield-preset-title">
                      Rendimento ({selectedYieldVal} {selectedYieldUnit}):
                    </span>
                    <span className="yield-preset-badge">
                      {formatProductYieldBadge(selectedProduct)}
                    </span>
                  </div>
                  <div className="yield-preset-buttons">
                    {[
                      { label: `1 Receita (${selectedYieldVal}${selectedYieldUnit})`, mult: 1 },
                      { label: `2 Receitas (${selectedYieldVal * 2}${selectedYieldUnit})`, mult: 2 },
                      { label: `½ Receita (${selectedYieldVal / 2}${selectedYieldUnit})`, mult: 0.5 },
                    ].map((preset) => {
                      const targetQty = selectedYieldVal * preset.mult;
                      const isPresetActive =
                        normalizeUnit(entryUnit) === selectedYieldUnit &&
                        Math.abs(newQuantity - targetQty) < 0.0001;

                      return (
                        <button
                          key={preset.label}
                          type="button"
                          className={`yield-preset-btn ${isPresetActive ? "active" : ""}`}
                          onClick={() => {
                            setEntryUnit(selectedYieldUnit);
                            setNewQuantity(targetQty);
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="form-group">
                <label>
                  {modalType === "in"
                    ? `Quantidade a adicionar (${entryUnit})`
                    : `Novo estoque total (${selectedProduct?.unit || "un"})`}
                </label>
                <NumberInput
                  step="any"
                  buttonStep={getRecommendedStepForUnit(entryUnit)}
                  min={modalType === "adjust" ? undefined : 0.0001}
                  value={newQuantity}
                  onChange={(e) => setNewQuantity(parseFloat(e.target.value) || 0)}
                  showButtons
                  required
                />
                {modalType === "in" && compatibleEntryUnits.length > 1 && (
                  <div style={{ marginTop: "8px" }}>
                    <label
                      style={{
                        fontSize: "12px",
                        color: "var(--haru-text-muted)",
                        marginBottom: "4px",
                        display: "block",
                      }}
                    >
                      Unidade da entrada / pacote:
                    </label>
                    <select
                      value={entryUnit}
                      onChange={(e) => handleEntryUnitChange(e.target.value)}
                      className="form-select"
                    >
                      {compatibleEntryUnits.map((u) => (
                        <option key={u.value} value={u.value}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {modalType === "in" && !hasSelectedYield && getUnitDimension(selectedProduct?.unit) === "mass" && (
                  <div className="stock-pkg-presets">
                    {[
                      { label: "Pacote 500g", qty: 500, unit: "g" },
                      { label: "Pacote 1kg", qty: 1, unit: "kg" },
                      { label: "Pacote 2kg", qty: 2, unit: "kg" },
                      { label: "Pacote 5kg", qty: 5, unit: "kg" },
                    ].map((pkg) => (
                      <button
                        key={pkg.label}
                        type="button"
                        onClick={() => {
                          setEntryUnit(pkg.unit);
                          setNewQuantity(pkg.qty);
                        }}
                        className={`stock-pkg-btn ${
                          entryUnit === pkg.unit && newQuantity === pkg.qty ? "active" : ""
                        }`}
                      >
                        {pkg.label}
                      </button>
                    ))}
                  </div>
                )}
                {modalType === "in" && (
                  <div className="stock-inc-presets">
                    {hasSelectedYield && normalizeUnit(entryUnit) === selectedYieldUnit && selectedYieldUnit !== "un" ? (
                      [
                        { label: `+50${selectedYieldUnit}`, inc: 50 },
                        { label: `+100${selectedYieldUnit}`, inc: 100 },
                        { label: `+500${selectedYieldUnit}`, inc: 500 },
                        { label: `+${selectedYieldVal}${selectedYieldUnit}`, inc: selectedYieldVal },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          className="stock-inc-btn"
                          onClick={() =>
                            setNewQuantity((prev) => Number(((prev || 0) + btn.inc).toFixed(4)))
                          }
                        >
                          {btn.label}
                        </button>
                      ))
                    ) : normalizeUnit(entryUnit) === "g" || normalizeUnit(entryUnit) === "ml" ? (
                      [50, 100, 250, 500].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          className="stock-inc-btn"
                          onClick={() =>
                            setNewQuantity((prev) => Number(((prev || 0) + inc).toFixed(4)))
                          }
                        >
                          +{inc}
                          {entryUnit}
                        </button>
                      ))
                    ) : (
                      [1, 5, 10, 20].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          className="stock-inc-btn"
                          onClick={() => setNewQuantity((prev) => (prev || 0) + inc)}
                        >
                          +{inc}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {selectedProduct && modalType === "in" && (
                <div className="stock-preview-balance">
                  <span className="stock-preview-balance-label">Novo saldo previsto:</span>
                  <div style={{ textAlign: "right" }}>
                    <span className="stock-preview-balance-val">
                      {predictedStockAfterEntry} {selectedProduct.unit || "un"}
                    </span>
                    {predictedEquivalence && (
                      <span className="stock-preview-balance-sub">
                        ({predictedEquivalence})
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Preview ao vivo da baixa de insumos (BOM) */}
              {modalType === "in" && loadingRecipePreview && (
                <p style={{ fontSize: "12px", color: "var(--haru-text-muted)", marginBottom: "14px" }}>
                  Carregando insumos da receita...
                </p>
              )}

              {modalType === "in" && consumptionPreview.length > 0 && (
                <div className="stock-bom-preview">
                  <div className="stock-bom-preview-title">
                    <Layers size={14} />
                    <span>Baixa automática de insumos (Receita)</span>
                  </div>
                  <ul className="stock-bom-preview-list">
                    {consumptionPreview.map((ing) => (
                      <li
                        key={ing.id}
                        className={`stock-bom-preview-item ${ing.willBeNegative ? "shortage" : ""}`}
                      >
                        <div className="stock-bom-ing-name">
                          {ing.willBeNegative && <AlertTriangle size={13} />}
                          <span>{ing.name}</span>
                        </div>
                        <div className="stock-bom-ing-nums">
                          <strong>
                            -{ing.consumedInStockUnit} {ing.stockUnit}
                          </strong>
                          <span>
                            ({ing.currentIngStock} → {ing.projectedIngStock})
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {modalType === "adjust" && (
                <p className="stock-adjust-hint">
                  O ajuste corrige apenas o saldo físico deste produto (não consome nem devolve insumos de receita). Para desfazer uma produção errada, use <strong>Histórico → Estornar</strong>.
                </p>
              )}

              <div
                className="modal-actions"
                style={{
                  marginTop: "20px",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                }}
              >
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="btn-secondary"
                >
                  Cancelar
                </button>
                <button type="submit" className="btn-primary">
                  {modalType === "in" ? "Confirmar Entrada" : "Salvar Ajuste"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Histórico e Estorno do Ledger */}
      {isHistoryModalOpen && (
        <div className="modal-overlay" onClick={() => setIsHistoryModalOpen(false)}>
          <div className="modal stock-history-modal" onClick={(e) => e.stopPropagation()}>
            <div className="stock-history-header">
              <h2>Histórico de Estoque</h2>
              <button
                type="button"
                className="stock-history-close"
                onClick={() => setIsHistoryModalOpen(false)}
                aria-label="Fechar histórico"
              >
                ✕
              </button>
            </div>

            <div className="form-group" style={{ marginBottom: "12px" }}>
              <select
                className="form-select"
                value={historyFilterProductId}
                onChange={(e) => {
                  const val = e.target.value;
                  setHistoryFilterProductId(val);
                  loadLedgerHistory(val);
                }}
              >
                <option value="">Todos os produtos e insumos</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="stock-history-list">
              {loadingHistory ? (
                <p className="stock-history-empty">Carregando movimentações...</p>
              ) : ledgerHistory.length === 0 ? (
                <p className="stock-history-empty">Nenhuma movimentação registrada.</p>
              ) : (() => {
                // Agrupa consumos (MANUFACTURING_CONSUMPTION) sob o card da respectiva produção pelo batchId
                const productionBatchIds = new Set<string>();
                const consumptionsByBatch = new Map<string, StockLedgerHistoryItem[]>();

                for (const item of ledgerHistory) {
                  if (item.batchId && item.type === "MANUFACTURING_PRODUCTION") {
                    productionBatchIds.add(item.batchId);
                  }
                }
                for (const item of ledgerHistory) {
                  if (
                    item.batchId &&
                    item.type === "MANUFACTURING_CONSUMPTION" &&
                    productionBatchIds.has(item.batchId)
                  ) {
                    const list = consumptionsByBatch.get(item.batchId) || [];
                    list.push(item);
                    consumptionsByBatch.set(item.batchId, list);
                  }
                }

                const visibleEntries = ledgerHistory.filter(
                  (item) =>
                    !(
                      item.batchId &&
                      item.type === "MANUFACTURING_CONSUMPTION" &&
                      productionBatchIds.has(item.batchId)
                    )
                );

                return visibleEntries.map((entry) => {
                  const meta = LEDGER_TYPE_LABELS[entry.type] || {
                    label: entry.type,
                    badgeClass: "adj",
                  };
                  const isPos = entry.quantity >= 0;
                  const dt = new Date(entry.createdAt);
                  const dateLabel = dt.toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  const batchConsumptions =
                    entry.batchId && entry.type === "MANUFACTURING_PRODUCTION"
                      ? consumptionsByBatch.get(entry.batchId) || []
                      : [];
                  const isBatchExpanded = Boolean(
                    entry.batchId && expandedHistoryBatches.has(entry.batchId)
                  );

                  return (
                    <div
                      key={entry.id}
                      className={`stock-history-row ${entry.isReversed ? "reversed" : ""}`}
                    >
                      <div className="stock-history-row-main">
                        <div className="stock-history-top">
                          <span className={`ledger-badge ledger-badge-${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          {entry.isReversed && (
                            <span className="ledger-badge ledger-badge-rev">Estornado</span>
                          )}
                          <span className="stock-history-date">{dateLabel}</span>
                        </div>
                        <div className="stock-history-prod">{entry.productName}</div>
                        {entry.notes && (
                          <div className="stock-history-notes">{entry.notes}</div>
                        )}
                        {batchConsumptions.length > 0 && entry.batchId && (
                          <>
                            <button
                              type="button"
                              className="stock-history-batch-toggle"
                              onClick={() => toggleHistoryBatch(entry.batchId!)}
                            >
                              <span>
                                {batchConsumptions.length}{" "}
                                {batchConsumptions.length === 1
                                  ? "insumo consumido"
                                  : "insumos consumidos"}
                              </span>
                              {isBatchExpanded ? (
                                <ChevronUp size={13} />
                              ) : (
                                <ChevronDown size={13} />
                              )}
                            </button>
                            {isBatchExpanded && (
                              <ul className="stock-history-batch-list">
                                {batchConsumptions.map((c) => (
                                  <li key={c.id} className="stock-history-batch-item">
                                    <span>{c.productName}</span>
                                    <strong>
                                      {Number(c.quantity.toFixed(4))} {c.productUnit}
                                    </strong>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </>
                        )}
                      </div>
                      <div className="stock-history-right">
                        <span className={`stock-history-qty ${isPos ? "pos" : "neg"}`}>
                          {isPos ? "+" : ""}
                          {Number(entry.quantity.toFixed(4))} {entry.productUnit}
                        </span>
                        {entry.canReverse && (
                          <button
                            type="button"
                            className="btn-reverse-entry"
                            disabled={reversingId === entry.id}
                            onClick={() => handleReverseEntry(entry)}
                          >
                            <RotateCcw size={12} />
                            <span>{reversingId === entry.id ? "..." : "Estornar"}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>
        </div>
      )}

      <FloatingActionButton
        menuItems={[
          {
            icon: <Megaphone size={16} />,
            label: "Divulgar Cookies Disponíveis",
            onClick: () => setIsBroadcastModalOpen(true),
          },
          {
            icon: <Flame size={16} />,
            label: "Sugestão de Fornada",
            onClick: () => setIsBakingModalOpen(true),
          },
          {
            icon: <History size={16} />,
            label: "Histórico / Estornar",
            onClick: () => handleOpenHistoryModal(),
          },
          {
            icon: <Trash2 size={16} />,
            label: "Registrar Descarte / Perda",
            onClick: () => navigate("/orders/new?mode=waste"),
          },
        ]}
      />

      <BakingSuggestionModal
        isOpen={isBakingModalOpen}
        onClose={() => setIsBakingModalOpen(false)}
        onStockUpdated={loadData}
        onToast={(message, type) => setToast({ message, type })}
      />

      <BroadcastMenuModal
        isOpen={isBroadcastModalOpen}
        onClose={() => setIsBroadcastModalOpen(false)}
        products={products}
        categories={categories}
        stockMap={stockQuantityMap}
        onCopied={() => {
          setToast({
            message: "Cardápio copiado para a área de transferência!",
            type: "success",
          });
        }}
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
