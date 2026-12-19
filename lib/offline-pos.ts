// [ADDED] Penyimpanan lokal POS agar katalog dan transaksi tetap tersedia saat perangkat offline.
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";

export type OfflineSyncStatus = "pending" | "syncing" | "synced" | "failed";
export type OfflinePaymentStatus = "confirmed" | "pending_confirmation" | "rejected";

export type OfflineProduct = {
  id: number;
  categoryId: number;
  name: string;
  sku: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  active: boolean;
};

export type OfflineCategory = { id: number; name: string; sortOrder: number };

export type OfflineBootstrap = {
  products: OfflineProduct[];
  categories: OfflineCategory[];
  outlet: { id: number; storeId: number; name: string };
  role: string;
};

export type OfflineSaleItem = {
  productId: number;
  productName: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
};

export type OfflineSale = {
  id: number;
  localId: string;
  invoiceNumber: string;
  customerName: string | null;
  orderType: string;
  paymentMethod: "Tunai" | "QRIS" | "Kartu" | "Transfer";
  status: "Selesai" | "Dibatalkan";
  paymentStatus: OfflinePaymentStatus;
  subtotal: number;
  discount: number;
  total: number;
  cashReceived: number | null;
  paymentProofUrl: string | null;
  paymentProofDataUrl?: string;
  createdAt: Date;
  syncStatus: OfflineSyncStatus;
  syncError: string | null;
  items: OfflineSaleItem[];
};

export type OfflineSaleInput = {
  storeId: number;
  outletId: number;
  customerName?: string;
  orderType: string;
  paymentMethod: OfflineSale["paymentMethod"];
  discount: number;
  cashReceived?: number;
  items: Array<{
    productId: number;
    productName: string;
    unitPrice: number;
    quantity: number;
  }>;
  paymentProofDataUrl?: string;
};

type StoredSale = Omit<OfflineSale, "createdAt"> & { createdAt: string };

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function database(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = (async () => {
      const db = await SQLite.openDatabaseAsync("heypost-offline.db");
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS pos_catalog_cache (
          store_id INTEGER NOT NULL,
          outlet_id INTEGER NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (store_id, outlet_id)
        );
        CREATE TABLE IF NOT EXISTS pos_offline_transactions (
          local_id TEXT PRIMARY KEY NOT NULL,
          store_id INTEGER NOT NULL,
          outlet_id INTEGER NOT NULL,
          invoice_number TEXT NOT NULL,
          payload TEXT NOT NULL,
          sync_status TEXT NOT NULL DEFAULT 'pending',
          sync_error TEXT,
          server_id INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS pos_offline_transactions_scope_idx
          ON pos_offline_transactions (store_id, outlet_id, created_at);
        CREATE INDEX IF NOT EXISTS pos_offline_transactions_sync_idx
          ON pos_offline_transactions (sync_status, created_at);
      `);
      return db;
    })();
  }
  return databasePromise;
}

export async function cacheOfflineBootstrap(
  storeId: number,
  outletId: number,
  payload: OfflineBootstrap,
): Promise<void> {
  const db = await database();
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO pos_catalog_cache (store_id, outlet_id, payload, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(store_id, outlet_id) DO UPDATE SET
       payload = excluded.payload,
       updated_at = excluded.updated_at`,
    storeId,
    outletId,
    JSON.stringify(payload),
    now,
  );
}

export async function getOfflineBootstrap(
  storeId: number,
  outletId: number,
): Promise<OfflineBootstrap | null> {
  const db = await database();
  const row = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM pos_catalog_cache WHERE store_id = ? AND outlet_id = ? LIMIT 1",
    storeId,
    outletId,
  );
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as OfflineBootstrap;
  } catch {
    return null;
  }
}

function createLocalId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

function createLocalInvoice(): string {
  const stamp = new Date().toISOString().slice(2, 10).replaceAll("-", "");
  return `HP${stamp}-OFF-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}

export async function saveOfflineSale(input: OfflineSaleInput): Promise<OfflineSale> {
  const db = await database();
  const localId = createLocalId();
  const invoiceNumber = createLocalInvoice();
  const createdAt = new Date();
  const items = input.items.map((item) => ({
    ...item,
    subtotal: item.unitPrice * item.quantity,
  }));
  const subtotal = items.reduce((sum, item) => sum + item.subtotal, 0);
  const discount = Math.min(subtotal, Math.max(0, input.discount));
  const total = subtotal - discount;
  const paymentStatus: OfflinePaymentStatus = input.paymentMethod === "Tunai"
    ? "confirmed"
    : "pending_confirmation";
  const sale: OfflineSale = {
    id: -Date.now(),
    localId,
    invoiceNumber,
    customerName: input.customerName?.trim() || null,
    orderType: input.orderType,
    paymentMethod: input.paymentMethod,
    status: "Selesai",
    paymentStatus,
    subtotal,
    discount,
    total,
    cashReceived: input.paymentMethod === "Tunai" ? input.cashReceived ?? 0 : total,
    paymentProofUrl: null,
    paymentProofDataUrl: input.paymentProofDataUrl,
    createdAt,
    syncStatus: "pending",
    syncError: null,
    items,
  };
  const stored: StoredSale = { ...sale, createdAt: createdAt.toISOString() };
  const now = new Date().toISOString();
  await db.runAsync(
    `INSERT INTO pos_offline_transactions
      (local_id, store_id, outlet_id, invoice_number, payload, sync_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
    localId,
    input.storeId,
    input.outletId,
    invoiceNumber,
    JSON.stringify(stored),
    createdAt.toISOString(),
    now,
  );
  // [ADDED] Kurangi stok cache lokal agar transaksi berikutnya memakai stok terbaru perangkat.
  const cached = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM pos_catalog_cache WHERE store_id = ? AND outlet_id = ? LIMIT 1",
    input.storeId,
    input.outletId,
  );
  if (cached) {
    try {
      const catalog = JSON.parse(cached.payload) as OfflineBootstrap;
      const quantities = new Map<number, number>();
      for (const item of input.items) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
      catalog.products = catalog.products.map((product) => ({
        ...product,
        stock: Math.max(0, product.stock - (quantities.get(product.id) ?? 0)),
      }));
      await db.runAsync(
        "UPDATE pos_catalog_cache SET payload = ?, updated_at = ? WHERE store_id = ? AND outlet_id = ?",
        JSON.stringify(catalog),
        now,
        input.storeId,
        input.outletId,
      );
    } catch {
      // [ADDED] Transaksi yang sudah tersimpan tetap dipertahankan jika cache katalog tidak dapat dibaca.
    }
  }
  return sale;
}

export async function getOfflineSales(
  storeId: number,
  outletId: number,
): Promise<OfflineSale[]> {
  const db = await database();
  const rows = await db.getAllAsync<{ payload: string; sync_status: string; sync_error: string | null }>(
    `SELECT payload, sync_status, sync_error
     FROM pos_offline_transactions
     WHERE store_id = ? AND outlet_id = ?
     ORDER BY created_at DESC`,
    storeId,
    outletId,
  );
  return rows.flatMap((row) => {
    try {
      const sale = JSON.parse(row.payload) as StoredSale;
      return [{
        ...sale,
        createdAt: new Date(sale.createdAt),
        syncStatus: row.sync_status as OfflineSyncStatus,
        syncError: row.sync_error,
      }];
    } catch {
      return [];
    }
  });
}

export async function getPendingOfflineSales(
  storeId: number,
  outletId: number,
): Promise<OfflineSale[]> {
  const rows = await getOfflineSales(storeId, outletId);
  return rows.filter((sale) => sale.syncStatus === "pending" || sale.syncStatus === "failed");
}

export async function updateOfflineSaleSync(
  localId: string,
  status: OfflineSyncStatus,
  error: string | null = null,
  serverId: number | null = null,
  serverSale?: Partial<OfflineSale>,
): Promise<void> {
  const db = await database();
  const row = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM pos_offline_transactions WHERE local_id = ? LIMIT 1",
    localId,
  );
  if (!row) return;
  let payload: StoredSale;
  try {
    payload = JSON.parse(row.payload) as StoredSale;
  } catch {
    return;
  }
  if (serverSale) {
    payload = {
      ...payload,
      ...serverSale,
      localId,
      createdAt: serverSale.createdAt instanceof Date
        ? serverSale.createdAt.toISOString()
        : payload.createdAt,
    } as StoredSale;
  }
  payload.syncStatus = status;
  payload.syncError = error;
  await db.runAsync(
    `UPDATE pos_offline_transactions
     SET payload = ?, sync_status = ?, sync_error = ?, server_id = COALESCE(?, server_id), updated_at = ?
     WHERE local_id = ?`,
    JSON.stringify(payload),
    status,
    error,
    serverId,
    new Date().toISOString(),
    localId,
  );
}

export async function updateOfflinePaymentStatus(
  localId: string,
  status: OfflinePaymentStatus,
): Promise<void> {
  const db = await database();
  const row = await db.getFirstAsync<{ payload: string }>(
    "SELECT payload FROM pos_offline_transactions WHERE local_id = ? LIMIT 1",
    localId,
  );
  if (!row) return;
  try {
    const payload = JSON.parse(row.payload) as StoredSale;
    payload.paymentStatus = status;
    await db.runAsync(
      "UPDATE pos_offline_transactions SET payload = ?, updated_at = ? WHERE local_id = ?",
      JSON.stringify(payload),
      new Date().toISOString(),
      localId,
    );
  } catch {
    // [ADDED] Data transaksi rusak tidak ditimpa dengan payload kosong.
  }
}


// [ADDED] Scope outlet terakhir agar kasir tetap dapat membuka data lokal setelah koneksi terputus.
export type OfflineScope = { storeId: number; outletId: number };

const OFFLINE_SCOPE_KEY = "heypost.offline.scope";

export async function saveOfflineScope(scope: OfflineScope): Promise<void> {
  await SecureStore.setItemAsync(OFFLINE_SCOPE_KEY, JSON.stringify(scope));
}

export async function getOfflineScope(): Promise<OfflineScope | null> {
  const value = await SecureStore.getItemAsync(OFFLINE_SCOPE_KEY);
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as OfflineScope;
    if (!Number.isInteger(parsed.storeId) || !Number.isInteger(parsed.outletId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

// [ADDED] Refresh list saat kasir menyimpan transaksi lokal.
export async function refreshOfflineSales(storeId: number, outletId: number): Promise<OfflineSale[]> {
  return getOfflineSales(storeId, outletId);
}
