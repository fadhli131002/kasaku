import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, ReceiptUploadResponse } from '../lib/api';
import {
  listOfflineReceipts,
  listOfflineTransactions,
  OfflinePendingReceipt,
  OfflinePendingTransaction,
  removeOfflineReceipt,
  removeOfflineTransaction,
} from '../lib/offline';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface OfflineContextValue {
  isOnline: boolean;
  syncing: boolean;
  pendingTransactions: OfflinePendingTransaction[];
  pendingReceipts: OfflinePendingReceipt[];
  refreshQueue: () => Promise<void>;
  syncNow: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);
  const [pendingTransactions, setPendingTransactions] = useState<OfflinePendingTransaction[]>([]);
  const [pendingReceipts, setPendingReceipts] = useState<OfflinePendingReceipt[]>([]);

  const refreshQueue = useCallback(async () => {
    if (!user) {
      setPendingTransactions([]);
      setPendingReceipts([]);
      return;
    }
    const [txs, rcps] = await Promise.all([
      listOfflineTransactions(user.id),
      listOfflineReceipts(user.id),
    ]);
    setPendingTransactions(txs);
    setPendingReceipts(rcps);
  }, [user]);

  const syncNow = useCallback(async () => {
    if (!user || !navigator.onLine || syncing) return;
    const [txs, rcps] = await Promise.all([
      listOfflineTransactions(user.id),
      listOfflineReceipts(user.id),
    ]);
    if (txs.length === 0 && rcps.length === 0) return;

    setSyncing(true);
    let syncedTxCount = 0;
    let syncedRcpCount = 0;

    try {
      // Sync transactions in chronological order using idempotent clientId
      const ordered = [...txs].reverse();
      for (const item of ordered) {
        try {
          await apiRequest('/transactions', {
            method: 'POST',
            body: JSON.stringify({
              kind: item.kind,
              amount: item.amount,
              occurredOn: item.occurredOn,
              walletId: item.walletId,
              categoryId: item.categoryId,
              note: item.note,
              clientId: item.clientId,
            }),
          });
          await removeOfflineTransaction(item.clientId);
          syncedTxCount++;
        } catch {
          // Stop on network error; retry on next online check
          break;
        }
      }

      // Sync queued receipts to server (FR-RCP-08)
      for (const rcp of [...rcps].reverse()) {
        try {
          const form = new FormData();
          form.append('file', rcp.blob, rcp.fileName || 'struk.jpg');
          const res = await fetch('/api/v1/receipts', {
            method: 'POST',
            body: form,
            credentials: 'include',
          });
          if (res.ok) {
            await (res.json() as Promise<ReceiptUploadResponse>).catch(() => null);
            await removeOfflineReceipt(rcp.localId);
            syncedRcpCount++;
          }
        } catch {
          break;
        }
      }

      await refreshQueue();
      if (syncedTxCount > 0 || syncedRcpCount > 0) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] }),
          queryClient.invalidateQueries({ queryKey: ['transactions'] }),
          queryClient.invalidateQueries({ queryKey: ['wallets'] }),
          queryClient.invalidateQueries({ queryKey: ['budgets'] }),
          queryClient.invalidateQueries({ queryKey: ['monthly-report'] }),
          queryClient.invalidateQueries({ queryKey: ['receipts'] }),
        ]);

        const parts: string[] = [];
        if (syncedTxCount > 0) parts.push(`${syncedTxCount} transaksi`);
        if (syncedRcpCount > 0) parts.push(`${syncedRcpCount} struk`);
        showToast({ message: `Sinkronisasi selesai: ${parts.join(' dan ')} terkirim.` });
      }
    } finally {
      setSyncing(false);
    }
  }, [user, syncing, refreshQueue, queryClient, showToast]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void syncNow();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncNow]);

  // Auto-sync on mount if online and queue non-empty
  useEffect(() => {
    if (user && isOnline && (pendingTransactions.length > 0 || pendingReceipts.length > 0)) {
      void syncNow();
    }
  }, [user, isOnline, pendingTransactions.length, pendingReceipts.length, syncNow]);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        syncing,
        pendingTransactions,
        pendingReceipts,
        refreshQueue,
        syncNow,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error('useOffline harus digunakan di dalam OfflineProvider');
  return ctx;
}
