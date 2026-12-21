// PRD 9.4 & FR-RCP-08: IndexedDB offline queue for transactions & pending receipts
import { openDB, DBSchema, IDBPDatabase } from 'idb';
import type { CategoryItem, WalletItem } from './api';

export interface OfflinePendingTransaction {
  clientId: string;
  userId: string;
  kind: 'income' | 'expense';
  amount: number;
  occurredOn: string;
  walletId: string;
  walletName: string;
  categoryId: string;
  categoryName: string;
  note: string;
  createdAt: string;
}

export interface OfflinePendingReceipt {
  localId: string;
  userId: string;
  blob: Blob;
  fileName: string;
  status: 'pending' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

interface KeuanganOfflineDB extends DBSchema {
  pendingTransactions: {
    key: string;
    value: OfflinePendingTransaction;
    indexes: { 'by-user': string };
  };
  pendingReceipts: {
    key: string;
    value: OfflinePendingReceipt;
    indexes: { 'by-user': string };
  };
  metaCache: {
    key: string;
    value: {
      key: string;
      wallets?: WalletItem[];
      categories?: CategoryItem[];
      updatedAt: number;
    };
  };
}

let dbPromise: Promise<IDBPDatabase<KeuanganOfflineDB>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<KeuanganOfflineDB>('keuangan-keluarga-offline', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('pendingTransactions')) {
          const store = db.createObjectStore('pendingTransactions', { keyPath: 'clientId' });
          store.createIndex('by-user', 'userId');
        }
        if (!db.objectStoreNames.contains('pendingReceipts')) {
          const store = db.createObjectStore('pendingReceipts', { keyPath: 'localId' });
          store.createIndex('by-user', 'userId');
        }
        if (!db.objectStoreNames.contains('metaCache')) {
          db.createObjectStore('metaCache', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function enqueueOfflineTransaction(item: OfflinePendingTransaction): Promise<void> {
  const db = await getDb();
  await db.put('pendingTransactions', item);
}

export async function listOfflineTransactions(userId: string): Promise<OfflinePendingTransaction[]> {
  const db = await getDb();
  const list = await db.getAllFromIndex('pendingTransactions', 'by-user', userId);
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeOfflineTransaction(clientId: string): Promise<void> {
  const db = await getDb();
  await db.delete('pendingTransactions', clientId);
}

export async function enqueueOfflineReceipt(item: OfflinePendingReceipt): Promise<void> {
  const db = await getDb();
  await db.put('pendingReceipts', item);
}

export async function listOfflineReceipts(userId: string): Promise<OfflinePendingReceipt[]> {
  const db = await getDb();
  const list = await db.getAllFromIndex('pendingReceipts', 'by-user', userId);
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function removeOfflineReceipt(localId: string): Promise<void> {
  const db = await getDb();
  await db.delete('pendingReceipts', localId);
}

export async function cacheUserMeta(
  userId: string,
  payload: { wallets?: WalletItem[]; categories?: CategoryItem[] }
): Promise<void> {
  const db = await getDb();
  const existing = (await db.get('metaCache', userId)) ?? { key: userId, updatedAt: Date.now() };
  await db.put('metaCache', {
    ...existing,
    ...(payload.wallets ? { wallets: payload.wallets } : {}),
    ...(payload.categories ? { categories: payload.categories } : {}),
    updatedAt: Date.now(),
  });
}

export async function getCachedUserMeta(userId: string) {
  const db = await getDb();
  return db.get('metaCache', userId);
}
