import { FloatingActionButton, NumberInput, Toast } from "@haru-control/ui";
import {
  getCompatibleUnitsForProduct,
  convertProductQuantity,
  convertQuantityBetweenUnits,
  normalizeUnit,
  getUnitDimension,
  getRecommendedStepForUnit,
} from "@haru-control/utils";
import { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Flame, Megaphone, Trash2, Search } from "lucide-react";
import api from "../services/api";
import BroadcastMenuModal from "../components/BroadcastMenuModal";
import BakingSuggestionModal from "../components/BakingSuggestionModal";
import "./Stock.css";

import { Category, Subcategory, Product } from "@haru-control/types";

interface StockItem {
  productId: string;
  productName: string;
  currentStock: number;
  warnings?: string[];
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
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [isBakingModalOpen, setIsBakingModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [onlyCritical, setOnlyCritical] = useState(false);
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

  const stockQuantityMap = useMemo(() => {
    const map = new Map<string, number>();
    stock.forEach((item) => map.set(item.productId, item.currentStock));
    return map;
  }, [stock]);

  const groupedStock = useMemo(() => {
    const stockMap = new Map<string, StockItem>();
    stock.forEach(item => stockMap.set(item.productId, item));

    const categoryMap: Record<string, {
      category?: Category;
      hasSubcategories: boolean;
      subgroups: Record<string, { id: string; subcategory?: Subcategory; name: string; items: { product: Product; stockItem: StockItem }[] }>;
      directItems: { product: Product; stockItem: StockItem }[];
    }> = {};

    categories.forEach(cat => {
      const hasSubs = Boolean(cat.subcategories && cat.subcategories.length > 0);
      const subMap: Record<string, { id: string; subcategory?: Subcategory; name: string; items: { product: Product; stockItem: StockItem }[] }> = {};
      if (hasSubs) {
        cat.subcategories!.forEach(sub => {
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

    products.forEach(p => {
      const catId = p.categoryId && categoryMap[p.categoryId] ? p.categoryId : "none";
      const catGroup = categoryMap[catId];
      const sItem = stockMap.get(p.id) || { productId: p.id, productName: p.name, currentStock: 0 };

      if (normalizedSearch && !p.name.toLowerCase().includes(normalizedSearch)) {
        return;
      }
      if (onlyCritical && sItem.currentStock >= 0) {
        return;
      }

      const entry = { product: p, stockItem: sItem };

      if (catGroup.hasSubcategories) {
        const subId = p.subcategoryId && catGroup.subgroups[p.subcategoryId] ? p.subcategoryId : "none";
        catGroup.subgroups[subId].items.push(entry);
      } else {
        catGroup.directItems.push(entry);
      }
    });

    Object.values(categoryMap).forEach(catGroup => {
      catGroup.directItems.sort((a, b) => a.product.name.localeCompare(b.product.name));
      Object.values(catGroup.subgroups).forEach(sub => {
        sub.items.sort((a, b) => a.product.name.localeCompare(b.product.name));
      });
    });

    const sortedCatIds = Object.keys(categoryMap).filter(id => {
      if (id === "none") {
        return categoryMap["none"].directItems.length > 0;
      }
      return true;
    }).sort((a, b) => {
      if (a === "none") return 1;
      if (b === "none") return -1;
      const catA = categoryMap[a].category;
      const catB = categoryMap[b].category;
      const priceA = catA?.price != null ? Number(catA.price) : Infinity;
      const priceB = catB?.price != null ? Number(catB.price) : Infinity;
      if (priceA !== priceB) return priceA - priceB;
      return (catA?.name || "").localeCompare(catB?.name || "");
    });

    return sortedCatIds.map(id => {
      const catGroup = categoryMap[id];
      const validSubgroups = Object.values(catGroup.subgroups).filter(sub => {
        if (!sub.subcategory && sub.items.length === 0) return false;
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
    }).filter(group => {
      if (normalizedSearch || onlyCritical) {
        return group.totalCount > 0;
      }
      return true;
    });
  }, [stock, products, categories, searchTerm, onlyCritical]);

  const handleOpenModal = (
    type: "in" | "adjust",
    productId?: string,
    currentStock?: number
  ) => {
    setModalType(type);
    setSelectedProductId(productId || "");
    const prod = products.find((p) => p.id === productId);
    if (type === "adjust") {
      setEntryUnit(normalizeUnit(prod?.unit || "un"));
      setNewQuantity(currentStock ?? 0);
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
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setSelectedProductId("");
    setNewQuantity(0);
  };

  const handleProductSelectChange = (productId: string) => {
    setSelectedProductId(productId);
    const prod = products.find((p) => p.id === productId);
    if (modalType === "adjust") {
      setEntryUnit(normalizeUnit(prod?.unit || "un"));
      const s = stock.find((item) => item.productId === productId);
      setNewQuantity(s ? s.currentStock : 0);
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
      alert("Selecione um produto");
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

      if (res.data?.warnings && res.data.warnings.length > 0) {
        setToast({
          message: `Estoque atualizado! ${res.data.warnings[0]}`,
          type: "error",
        });
      } else {
        setToast({
          message: modalType === "in" ? "Entrada registrada no estoque!" : "Estoque ajustado com sucesso!",
          type: "success",
        });
      }

      loadStock();
      handleCloseModal();
    } catch (error) {
      console.error("Erro ao atualizar estoque:", error);
      alert("Erro ao atualizar estoque");
    }
  };

  const selectedProduct = products.find(p => p.id === selectedProductId);
  const currentStockForSelected = stock.find(s => s.productId === selectedProductId)?.currentStock ?? 0;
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

  const negativeStockCount = useMemo(
    () => stock.filter((s) => s.currentStock < 0).length,
    [stock]
  );

  const renderStockCard = ({ product, stockItem }: { product: Product; stockItem: StockItem }) => (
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
          <span className="product-unit">
            {" "}{product.unit || 'un'}
          </span>
          {product.recipeYield && Number(product.recipeYield) > 0 && product.recipeYieldUnit && (
            <span className="stock-yield-sub">
              {normalizeUnit(product.unit) === "un" ? (
                `(~${Number((stockItem.currentStock * Number(product.recipeYield)).toFixed(1))} ${product.recipeYieldUnit})`
              ) : (
                `(~${Number((stockItem.currentStock / Number(product.recipeYield)).toFixed(2))} receitas)`
              )}
            </span>
          )}
        </p>
        <div className="product-badges stock-badges-row">
          {product.recipeYield != null && Number(product.recipeYield) > 0 && product.recipeYieldUnit && (
            <span className="stock-pill stock-pill-yield">
              1 {normalizeUnit(product.unit) === "un" ? "un" : "receita"} = {Number(product.recipeYield)}{product.recipeYieldUnit}
            </span>
          )}
          {stockItem.currentStock < 0 && (
            <span className="stock-pill stock-pill-neg">
              Negativo
            </span>
          )}
          {stockItem.warnings && stockItem.warnings.length > 0 && stockItem.warnings.map((warning, index) => (
            <span key={index} className="stock-pill stock-pill-warn">
              {warning}
            </span>
          ))}
          {product.isSellable && (
            <span className="stock-pill stock-pill-sell">
              Venda
            </span>
          )}
          {product.isPurchasable && (
            <span className="stock-pill stock-pill-buy">
              Compra
            </span>
          )}
        </div>
      </div>
    </div>
  );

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

      <div className="stock-quick-actions">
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
          <button
            type="button"
            className={`stock-filter-chip ${!onlyCritical ? "active" : ""}`}
            onClick={() => setOnlyCritical(false)}
          >
            Todos
          </button>
          <button
            type="button"
            className={`stock-filter-chip ${onlyCritical ? "active" : ""}`}
            onClick={() => setOnlyCritical(true)}
          >
            Negativos
          </button>
        </div>
      </div>

      <div className="stock-list">
        {products.length === 0 ? (
          <p style={{ textAlign: "center", padding: "40px", color: "#999" }}>
            Nenhum produto cadastrado no estoque.
          </p>
        ) : (
          groupedStock.map(group => (
            <div key={group.id} className="stock-category-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '24px 0 10px', borderBottom: '2px solid #eee', paddingBottom: '5px' }}>
                <h2 className="category-title" style={{ margin: 0, border: 'none', padding: 0 }}>
                  {group.name}
                </h2>
              </div>
              {group.totalCount === 0 ? (
                <p style={{ color: '#999', fontSize: '14px', fontStyle: 'italic', padding: '8px 0 16px' }}>
                  Nenhum item nesta categoria.
                </p>
              ) : group.hasSubcategories ? (
                group.subgroups.map(subgroup => (
                  <div key={subgroup.id} className="subcategory-group">
                    <div className="subcategory-header">
                      <h3 className="subcategory-title">
                        {subgroup.subcategory ? `🏷️ ${subgroup.name}` : `📦 ${subgroup.name}`}
                      </h3>
                    </div>
                    {subgroup.items.length === 0 ? (
                      <p style={{ color: '#aaa', fontSize: '13px', fontStyle: 'italic', margin: '4px 0 12px' }}>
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

      {isModalOpen && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>
              {modalType === "in" ? "Entrada de Estoque" : "Ajustar Estoque"}
            </h2>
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
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "10px 14px",
                    background: "#f8fafc",
                    borderRadius: "8px",
                    border: "1px solid #e2e8f0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontSize: "13px", color: "#64748b" }}>
                    Estoque atual:
                  </span>
                  <span
                    style={{
                      fontWeight: "700",
                      fontSize: "15px",
                      color: currentStockForSelected < 0 ? "#dc2626" : "#334155",
                    }}
                  >
                    {currentStockForSelected} {selectedProduct.unit || "un"}
                  </span>
                </div>
              )}

              {modalType === "in" && hasSelectedYield && selectedYieldUnit && (
                <div className="yield-preset-box">
                  <div className="yield-preset-header">
                    <span className="yield-preset-title">🥣 Rendimento da Receita:</span>
                    <span className="yield-preset-badge">
                      1 {normalizeUnit(selectedProduct?.unit) === "un" ? "un" : "receita"} = {selectedYieldVal} {selectedYieldUnit}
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
                          🥣 {preset.label}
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
                    <label style={{ fontSize: "12px", color: "#64748b", marginBottom: "4px", display: "block" }}>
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
                  <div style={{ display: "flex", gap: "6px", marginTop: "8px", flexWrap: "wrap" }}>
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
                        style={{
                          flex: 1,
                          minWidth: "70px",
                          padding: "6px 4px",
                          background:
                            entryUnit === pkg.unit && newQuantity === pkg.qty
                              ? "#4f46e5"
                              : "#eef2ff",
                          border: "1px solid #c7d2fe",
                          borderRadius: "6px",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          color:
                            entryUnit === pkg.unit && newQuantity === pkg.qty
                              ? "#ffffff"
                              : "#3730a3",
                          cursor: "pointer",
                        }}
                      >
                        📦 {pkg.label}
                      </button>
                    ))}
                  </div>
                )}
                {modalType === "in" && (
                  <div style={{ display: "flex", gap: "8px", marginTop: "8px", flexWrap: "wrap" }}>
                    {hasSelectedYield && normalizeUnit(entryUnit) === selectedYieldUnit ? (
                      [
                        { label: `+50${selectedYieldUnit}`, inc: 50 },
                        { label: `+100${selectedYieldUnit}`, inc: 100 },
                        { label: `+500${selectedYieldUnit}`, inc: 500 },
                        { label: `+${selectedYieldVal}${selectedYieldUnit}`, inc: selectedYieldVal },
                      ].map((btn) => (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => setNewQuantity((prev) => Number(((prev || 0) + btn.inc).toFixed(4)))}
                          style={{
                            flex: 1,
                            minWidth: "60px",
                            padding: "6px 0",
                            background: "#f1f5f9",
                            border: "1px solid #cbd5e1",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#334155",
                            cursor: "pointer",
                          }}
                        >
                          {btn.label}
                        </button>
                      ))
                    ) : normalizeUnit(entryUnit) === "g" || normalizeUnit(entryUnit) === "ml" ? (
                      [50, 100, 250, 500].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() => setNewQuantity((prev) => Number(((prev || 0) + inc).toFixed(4)))}
                          style={{
                            flex: 1,
                            padding: "6px 0",
                            background: "#f1f5f9",
                            border: "1px solid #cbd5e1",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#334155",
                            cursor: "pointer",
                          }}
                        >
                          +{inc}{entryUnit}
                        </button>
                      ))
                    ) : (
                      [1, 5, 10, 20].map((inc) => (
                        <button
                          key={inc}
                          type="button"
                          onClick={() => setNewQuantity((prev) => (prev || 0) + inc)}
                          style={{
                            flex: 1,
                            padding: "6px 0",
                            background: "#f1f5f9",
                            border: "1px solid #cbd5e1",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#334155",
                            cursor: "pointer",
                          }}
                        >
                          +{inc}
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {selectedProduct && modalType === "in" && (
                <div
                  style={{
                    marginBottom: "16px",
                    padding: "10px 14px",
                    background: "#f0fdf4",
                    borderRadius: "8px",
                    border: "1px solid #bbf7d0",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontSize: "13px", color: "#166534" }}>
                    Novo saldo previsto:
                  </span>
                  <div style={{ textAlign: "right" }}>
                    <span
                      style={{
                        fontWeight: "700",
                        fontSize: "15px",
                        color: "#15803d",
                      }}
                    >
                      {Number((Number(currentStockForSelected) + Number(convertedInStockUnit)).toFixed(4))} {selectedProduct.unit || "un"}
                    </span>
                    {hasSelectedYield && (
                      <span
                        style={{
                          display: "block",
                          fontSize: "12px",
                          color: "#166534",
                          marginTop: "2px",
                        }}
                      >
                        {normalizeUnit(selectedProduct.unit) === "un" ? (
                          `(~${Number(((Number(currentStockForSelected) + Number(convertedInStockUnit)) * selectedYieldVal).toFixed(1))} ${selectedYieldUnit})`
                        ) : (
                          `(~${Number(((Number(currentStockForSelected) + Number(convertedInStockUnit)) / selectedYieldVal).toFixed(2))} un)`
                        )}
                      </span>
                    )}
                  </div>
                </div>
              )}


              <div
                className="modal-actions"
                style={{
                  marginTop: "24px",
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
                <button
                  type="submit"
                  className="btn-primary"
                >
                  {modalType === "in" ? "➕ Confirmar Entrada" : "Salvar Ajuste"}
                </button>
              </div>

              <div style={{ marginTop: "16px", textAlign: "center" }}>
                {modalType === "in" ? (
                  <button
                    type="button"
                    onClick={() => {
                      setModalType("adjust");
                      setNewQuantity(currentStockForSelected);
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#64748b",
                      fontSize: "12px",
                      textDecoration: "underline",
                      cursor: "pointer",
                      padding: "4px 8px",
                    }}
                  >
                    ⚖️ Precisa corrigir o saldo total? Fazer balanço/ajuste
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setModalType("in");
                      setNewQuantity(1);
                    }}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#4f46e5",
                      fontSize: "12px",
                      textDecoration: "underline",
                      cursor: "pointer",
                      padding: "4px 8px",
                    }}
                  >
                    📥 Voltar para Entrada de Estoque
                  </button>
                )}
              </div>
            </form>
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
          setToast({ message: "Cardápio copiado para a área de transferência!", type: "success" });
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
