// Prisma-like types (duplicated to avoid importing @prisma/client in frontend)
export enum OrderStatus {
  DRAFT = "DRAFT",
  PENDING = "PENDING",
  READY = "READY",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED",
}

export interface Category {
  id: string;
  name: string;
  price?: number | null;
  observation?: string | null;
  createdAt: Date;
  updatedAt: Date;
  subcategories?: Subcategory[];
}

export interface Subcategory {
  id: string;
  name: string;
  categoryId: string;
  price?: number | null;
  observation?: string | null;
  createdAt: Date;
  updatedAt: Date;
  category?: Category;
}

export interface Product {
  id: string;
  name: string;
  unit: string;
  price: number;
  categoryId?: string | null;
  subcategoryId?: string | null;
  isSellable?: boolean;
  isPurchasable?: boolean;
  description?: string | null;
  recipeYield?: number | null;
  recipeYieldUnit?: string | null;
  category?: Category | null;
  subcategory?: Subcategory | null;
  _count?: {
    recipeItems?: number;
    usedIn?: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  observation: string | null;
  createdAt: Date;
}

export interface Order {
  id: string;
  customerId: string | null;
  status: OrderStatus;
  totalPrice: number;
  deliveryFee: number;
  address: string | null;
  pushoverReceipt?: string | null;
  acknowledgedAt?: Date | string | null;
  completedAt?: Date | string | null;
  notify?: boolean;
  createdAt: Date;
  updatedAt: Date;
  customer?: Customer | null;
  items?: OrderItem[];
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  product?: Product | null;
}

export interface Sale {
  id: string;
  orderId: string;
  createdAt: Date;
}

export enum WasteReason {
  EXPIRED = "EXPIRED",
  DAMAGE = "DAMAGE",
  BAKING_FAILURE = "BAKING_FAILURE",
  TASTING = "TASTING",
  OTHER = "OTHER",
}

export const WASTE_REASON_LABELS: Record<WasteReason, string> = {
  [WasteReason.EXPIRED]: "Validade Vencida",
  [WasteReason.DAMAGE]: "Quebra / Avaria",
  [WasteReason.BAKING_FAILURE]: "Falha de Forno / Preparo",
  [WasteReason.TASTING]: "Teste / Degustação",
  [WasteReason.OTHER]: "Outro Motivo",
};

export const WASTE_REASON_ICONS: Record<WasteReason, string> = {
  [WasteReason.EXPIRED]: "⏳",
  [WasteReason.DAMAGE]: "💥",
  [WasteReason.BAKING_FAILURE]: "🔥",
  [WasteReason.TASTING]: "🍴",
  [WasteReason.OTHER]: "📝",
};

export interface LedgerEntry {
  id: string;
  productId: string;
  orderId: string | null;
  batchId?: string | null;
  quantity: number;
  type: string;
  wasteReason?: WasteReason | string | null;
  notes?: string | null;
  createdAt: Date;
}

// DTOs
export interface CreateCategoryDto {
  name: string;
  price?: number;
  observation?: string;
}

export interface UpdateCategoryDto {
  name?: string;
  price?: number;
  observation?: string;
}

export interface CreateSubcategoryDto {
  name: string;
  categoryId: string;
  price?: number;
  observation?: string;
}

export interface UpdateSubcategoryDto {
  name?: string;
  categoryId?: string;
  price?: number;
  observation?: string;
}

export interface CreateProductDto {
  name: string;
  unit: string;
  price: number;
  categoryId?: string;
  subcategoryId?: string;
  isSellable?: boolean;
  isPurchasable?: boolean;
  description?: string;
  recipeYield?: number | null;
  recipeYieldUnit?: string | null;
}

export interface UpdateProductDto {
  name?: string;
  unit?: string;
  price?: number;
  categoryId?: string;
  subcategoryId?: string;
  isSellable?: boolean;
  isPurchasable?: boolean;
  description?: string;
  recipeYield?: number | null;
  recipeYieldUnit?: string | null;
}

export interface CreateOrderItemDto {
  productId: string;
  quantity: number;
}

export interface CreateOrderDto {
  customerId?: string;
  items: CreateOrderItemDto[];
  address?: string;
}

export interface UpdateOrderDto {
  items?: CreateOrderItemDto[];
  status?: "DRAFT" | "PENDING" | "READY" | "COMPLETED" | "CANCELLED";
  address?: string;
}

export interface StockInDto {
  productId: string;
  quantity: number;
}

export interface StockAdjustDto {
  productId: string;
  quantity: number;
}

export interface StockWasteDto {
  productId: string;
  quantity: number;
  reason: WasteReason;
  notes?: string;
}

export interface MonthlyProjection {
  isCurrentMonth: boolean;
  projectedRevenue: number;
  dailyAverage: number;
  elapsedDays: number;
  remainingDays: number;
  totalDaysInMonth: number;
}

export interface WasteMetricsItem {
  reason: WasteReason;
  label: string;
  icon: string;
  quantity: number;
  estimatedCost: number;
  percentage: number;
}

export interface TopWastedProduct {
  productId: string;
  productName: string;
  unit: string;
  quantity: number;
  estimatedCost: number;
  mainReason: string;
}

export interface WasteMetrics {
  totalQuantity: number;
  estimatedLossCost: number;
  byReason: WasteMetricsItem[];
  topWastedProducts: TopWastedProduct[];
}

export interface InsightsMetrics {
  period: {
    startDate: string;
    endDate: string;
  };
  summary: {
    totalRevenue: number;
    productsRevenue: number;
    deliveryRevenue: number;
    totalOrders: number;
    averageTicket: number;
    totalCookiesSold: number;
  };
  monthlyProjection: MonthlyProjection;
  wasteMetrics: WasteMetrics;
  revenueComposition: {
    productsRevenue: number;
    deliveryRevenue: number;
    totalRevenue: number;
    productsPercent: number;
    deliveryPercent: number;
  };
  dailyEvolution: {
    date: string;
    formattedDate: string;
    revenue: number;
    ordersCount: number;
  }[];
  topProductsByQuantity: {
    productId: string;
    productName: string;
    quantity: number;
    revenue: number;
  }[];
  topProductsByRevenue: {
    productId: string;
    productName: string;
    quantity: number;
    revenue: number;
  }[];
  salesByCategory: {
    name: string;
    revenue: number;
    quantity: number;
    percentage: number;
  }[];
  peakHours: {
    hour: string;
    hourNumber: number;
    ordersCount: number;
    revenue: number;
  }[];
  dayOfWeekMovement: {
    dayIndex: number;
    dayName: string;
    shortName: string;
    ordersCount: number;
    revenue: number;
  }[];
  topCustomers: {
    customerId: string;
    name: string;
    phone?: string;
    ordersCount: number;
    totalSpent: number;
    averageSpent: number;
  }[];
}

// Response types
export interface StockSnapshot {
  productId: string;
  productName: string;
  currentStock: number;
  warnings?: string[];
}

export interface OrderResponse {
  id: string;
  customerId?: string;
  status: string;
  totalPrice: number;
  items: OrderItemResponse[];
  address?: string | null;
  pushoverReceipt?: string | null;
  acknowledgedAt?: Date | string | null;
  completedAt?: Date | string | null;
  notify?: boolean;
  createdAt: Date;
  updatedAt: Date;
  warnings?: string[];
}

export interface OrderItemResponse {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
}

export interface ProductResponse {
  id: string;
  name: string;
  unit: string;
  price: number;
  createdAt: Date;
  updatedAt: Date;
}

// Baking Suggestion & Production Planning
export interface BakingSuggestionDayBreakdown {
  date: string; // YYYY-MM-DD
  dayOfWeek: number; // 0-6
  dayName: string; // "Segunda", "Terça", etc.
  shortName: string; // "Seg", "Ter", etc.
  predictedSales: number;
}

export interface MissingIngredient {
  productId: string;
  productName: string;
  unit: string;
  required: number;
  available: number;
  missing: number;
}

export interface BakingSuggestionItem {
  productId: string;
  productName: string;
  categoryName?: string;
  subcategoryName?: string;
  unit: string;
  currentStock: number;
  dailyForecast: BakingSuggestionDayBreakdown[];
  totalDemand: number;
  safetyMargin: number;
  netNeeded: number;
  suggestedBake: number;
  batchSize?: number;
  hasSufficientIngredients: boolean;
  missingIngredients: MissingIngredient[];
}

export interface ConsolidatedIngredient {
  productId: string;
  productName: string;
  unit: string;
  required: number;
  available: number;
  missing: number;
  batchesNeeded?: number | null;
  batchesMissing?: number | null;
  recipeYield?: number | null;
  recipeYieldUnit?: string | null;
  usedByProducts: { productName: string; quantity: number }[];
}

export interface BakingSuggestionResponse {
  startDate: string;
  targetDate: string;
  daysCount: number;
  safetyMargin: number;
  items: BakingSuggestionItem[];
  consolidatedIngredients?: ConsolidatedIngredient[];
}

export interface RecipeUsedInItem {
  id: string;
  parentId: string;
  parentName: string;
  parentUnit: string;
  quantity: number;
  unit: string;
}

export interface RecipeDetailsResponse {
  items: {
    id: string;
    childId: string;
    quantity: number;
    unit: string;
    child: Product;
    estimatedCost: number;
  }[];
  usedIn: RecipeUsedInItem[];
  batchFactor: number;
  totalWeightGrams: number;
  costSummary: {
    batchCost: number;
    unitCost: number;
    sellingPrice: number;
    marginAmount: number;
    marginPercent: number | null;
    hasZeroPriceIngredients: boolean;
  };
}

export interface StockLedgerHistoryItem {
  id: string;
  productId: string;
  productName: string;
  productUnit: string;
  quantity: number;
  type: string;
  wasteReason?: WasteReason | string | null;
  notes?: string | null;
  orderId?: string | null;
  batchId?: string | null;
  isReversed?: boolean;
  canReverse?: boolean;
  createdAt: string;
}

export interface StockInBatchItemDto {
  productId: string;
  quantity: number;
}

export interface StockInBatchDto {
  items: StockInBatchItemDto[];
  notes?: string;
}
