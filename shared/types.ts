export type PaymentMethod = 'cash' | 'qris';

export type TransactionStatus = 'completed' | 'voided';

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  costPrice: number; // HPP / harga modal
  stock: number;
  minStock: number;
  unit: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  price: number;
  costPrice: number;
  qty: number;
  discount: number; // per-line nominal discount
  isCustom?: boolean;
}

export interface CheckoutItemInput {
  productId: string;
  qty: number;
  discount?: number;
  customName?: string;
  customPrice?: number;
}

export interface DraftOrder {
  id: string;
  label: string;
  createdAt: string;
  items: CartItem[];
  discountValue: string;
  discountMode: 'rp' | 'pct';
  note: string;
  customerName?: string;
}

export interface TransactionItem {
  productId: string;
  sku: string;
  name: string;
  price: number;
  costPrice: number;
  qty: number;
  discount: number;
  subtotal: number;
}

export interface Transaction {
  id: string;
  invoiceNo: string;
  createdAt: string;
  items: TransactionItem[];
  subtotal: number;
  discount: number;
  taxRate: number;
  taxAmount: number;
  total: number;
  totalCost: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  changeAmount: number;
  qrisPayload?: string;
  cashierName: string;
  customerName?: string;
  note?: string;
  status: TransactionStatus;
  voidedAt?: string;
  voidReason?: string;
}

export interface CategoryItem {
  id: string;
  name: string;
  color: 'emerald' | 'teal' | 'amber' | 'sky' | 'rose' | 'slate';
}

export interface StockConfig {
  defaultMinStock: number;
  units: string[];
  stockPresets: number[];
  allowNegativeStock: boolean;
}

export type CashMovementType = 'opening' | 'cash_in' | 'cash_out' | 'deposit';

export interface CashMovement {
  id: string;
  createdAt: string;
  type: CashMovementType;
  amount: number;
  description: string;
  operatorName: string;
}

export interface ShiftCloseRecord {
  id: string;
  createdAt: string;
  operatorName: string;
  systemCash: number;
  physicalCash: number;
  variance: number;
  note?: string;
}

export type StockMovementType = 'sale' | 'void' | 'restock' | 'opname' | 'manual';

export interface StockMovement {
  id: string;
  createdAt: string;
  productId: string;
  productName: string;
  sku: string;
  type: StockMovementType;
  delta: number;
  beforeStock: number;
  afterStock: number;
  reference: string;
}

export interface StockOpnameEntry {
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  systemStock: number;
  physicalStock: number;
  variance: number;
  costPrice: number;
  varianceValue: number;
}

export interface StockOpnameSession {
  id: string;
  code: string;
  createdAt: string;
  officerName: string;
  note?: string;
  totalItems: number;
  discrepancyCount: number;
  totalVarianceValue: number;
  entries: StockOpnameEntry[];
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  taxRate: number; // percentage e.g. 0 or 11
  cashierName: string;
  staticQris: string;
  updatedAt: string;
}

export interface AuthProfile {
  username: string;
  displayName: string;
  isDefaultPassword: boolean;
}

export interface AppDatabase {
  products: Product[];
  transactions: Transaction[];
  stockOpnames: StockOpnameSession[];
  categories: CategoryItem[];
  stockConfig: StockConfig;
  cashMovements: CashMovement[];
  shiftCloses: ShiftCloseRecord[];
  stockMovements: StockMovement[];
  settings: StoreSettings;
}

export interface CashLedgerEntry {
  id: string;
  createdAt: string;
  kind: 'sale_cash' | 'sale_qris' | 'void_cash' | 'opening' | 'cash_in' | 'cash_out' | 'deposit';
  label: string;
  description: string;
  amount: number;
  affectsDrawer: boolean;
  drawerDelta: number;
  runningDrawerBalance: number;
  cashMovementId?: string;
}

export interface FinanceSummary {
  range: 'today' | '7d' | 'month' | 'all';
  // Live Cash Drawer (overall current state in register)
  drawerOpening: number;
  drawerCashSales: number;
  drawerCashIn: number;
  drawerCashOut: number;
  drawerDeposits: number;
  currentDrawerBalance: number;
  // Period P&L
  grossSales: number;
  totalDiscount: number;
  netSalesBeforeTax: number;
  totalTax: number;
  totalCollected: number;
  periodCashSales: number;
  periodQrisSales: number;
  cashTxCount: number;
  qrisTxCount: number;
  totalCost: number;
  grossProfit: number;
  grossMarginPct: number;
  operatingExpenses: number;
  netOperatingProfit: number;
  // Inventory Valuation
  inventoryCostValue: number;
  inventoryRetailValue: number;
  potentialInventoryProfit: number;
  // Chronological Ledger (newest first)
  ledger: CashLedgerEntry[];
}

export interface DailyReportSummary {
  date: string;
  transactionCount: number;
  voidedCount: number;
  grossSales: number;
  totalDiscount: number;
  totalTax: number;
  netSales: number;
  totalCost: number;
  grossProfit: number;
  cashTotal: number;
  cashCount: number;
  qrisTotal: number;
  qrisCount: number;
  itemsSold: number;
  transactions: Transaction[];
}

export interface MonthlyReportDayRow {
  date: string;
  transactionCount: number;
  netSales: number;
  cashTotal: number;
  qrisTotal: number;
  grossProfit: number;
}

export interface MonthlyReportSummary {
  month: string; // YYYY-MM
  transactionCount: number;
  voidedCount: number;
  grossSales: number;
  totalDiscount: number;
  totalTax: number;
  netSales: number;
  totalCost: number;
  grossProfit: number;
  cashTotal: number;
  cashCount: number;
  qrisTotal: number;
  qrisCount: number;
  itemsSold: number;
  opnameCount: number;
  dailyBreakdown: MonthlyReportDayRow[];
}

export interface AnalyticsSummary {
  range: 'today' | '7d' | '30d';
  totalRevenue: number;
  totalProfit: number;
  totalTransactions: number;
  averageOrderValue: number;
  itemsSold: number;
  cashRevenue: number;
  qrisRevenue: number;
  cashCount: number;
  qrisCount: number;
  trend: { label: string; revenue: number; profit: number; count: number }[];
  topProducts: {
    productId: string;
    name: string;
    qty: number;
    revenue: number;
    profit: number;
  }[];
  categoryBreakdown: { category: string; revenue: number; qty: number }[];
  lowStockProducts: Product[];
}

export type WaGatewayProvider = 'generic' | 'whatsapp_cloud' | 'callmebot' | 'fonnte';

export type WaSttProvider = 'groq' | 'openai' | 'custom';

export interface WaBotConfig {
  enabled: boolean;
  provider: WaGatewayProvider;
  apiUrl: string;
  apiToken: string;
  phoneNumberId: string;
  callmebotApiKey: string;
  webhookSecret: string;
  notifyOnNewTx: boolean;
  notifyNumbers: string[];
  allowOrderFromWa: boolean;
  allowedOrderNumbers: string[];
  allowPublicOrder: boolean;
  defaultPaymentMethod: PaymentMethod;
  sttProvider: WaSttProvider;
  sttApiUrl: string;
  sttApiKey: string;
  sttModel: string;
  updatedAt: string;
}

export interface WaMessageLog {
  id: string;
  createdAt: string;
  direction: 'inbound' | 'outbound';
  kind: 'notification' | 'order_text' | 'order_voice' | 'reply' | 'test';
  sender: string;
  recipient: string;
  rawText: string;
  transcript?: string;
  invoiceNo?: string;
  status: 'sent' | 'processed' | 'ignored' | 'failed';
  error?: string;
}
