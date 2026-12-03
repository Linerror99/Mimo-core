"use client";

import React, { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { TimelineView } from "@/components/features/timeline/timeline-view";
import { accountService } from "@/services/account-service";
import { bankingService } from "@/services/banking-service";
import { categoryService } from "@/services/category-service";
import { transactionService } from "@/services/transaction-service";
import { recurringService } from "@/services/recurring-service";
import { exportService } from "@/services/export-service";
import { getMonthDateRange } from "@/lib/utils";
import type {
  RecurringTemplateCreate,
  RecurringTemplateUpdate,
} from "@/types/recurring-template";
import type {
  RecurringTransactionCreate,
  TransactionCreate,
  TransactionUpdate,
} from "@/types/transaction";

function TimelineContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const { startDate, endDate } = getMonthDateRange(year, month);

  const { data: transactions = [], isLoading: loadingTx } = useQuery({
    queryKey: ["transactions", year, month],
    queryFn: () =>
      transactionService.list({ start_date: startDate, end_date: endDate }),
  });

  const { data: allTransactions = [] } = useQuery({
    queryKey: ["transactions", "all"],
    queryFn: () => transactionService.list(),
    staleTime: 60_000,
  });

  const { data: templates = [] } = useQuery({
    queryKey: ["recurring-templates"],
    queryFn: () => recurringService.list(),
  });

  const { data: accounts = [], isLoading: loadingAcc } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => accountService.list(),
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: () => categoryService.list(),
  });

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["transactions"] }),
      queryClient.invalidateQueries({ queryKey: ["accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["projections"] }),
      queryClient.invalidateQueries({ queryKey: ["recurring-templates"] }),
      queryClient.invalidateQueries({ queryKey: ["goals"] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] }),
      queryClient.invalidateQueries({ queryKey: ["project-detail"] }),
      queryClient.invalidateQueries({ queryKey: ["project-simulation"] }),
    ]);
  };

  const handleCreateTransaction = async (
    payload: TransactionCreate | RecurringTransactionCreate,
    isRecurring: boolean
  ) => {
    try {
      if (isRecurring) {
        await transactionService.createRecurring(
          payload as RecurringTransactionCreate
        );
      } else {
        await transactionService.create(payload);
      }
      toast.success("Transaction enregistrée");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création impossible");
      throw err;
    }
  };

  const handleUpdateTransaction = async (
    id: string,
    payload: TransactionUpdate
  ) => {
    try {
      await transactionService.update(id, payload);
      toast.success("Transaction mise à jour");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
      throw err;
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    try {
      await transactionService.remove(id);
      toast.success("Transaction déplacée vers la corbeille");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible");
    }
  };

  const handleValidateTransaction = async (id: string, newAmount?: number) => {
    try {
      await transactionService.validate(id, newAmount);
      toast.success(
        newAmount !== undefined
          ? "Transaction validée avec le montant ajusté"
          : "Transaction validée"
      );
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Validation impossible");
    }
  };

  const handlePostponeTransaction = async (id: string, newDate: string) => {
    try {
      await transactionService.postpone(id, newDate);
      toast.success("Transaction reportée");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Report impossible");
    }
  };

  const handleCancelTransaction = async (id: string) => {
    try {
      await transactionService.cancel(id);
      toast.success("Échéance annulée");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Annulation impossible");
    }
  };

  const handleCreateTemplate = async (payload: RecurringTemplateCreate) => {
    try {
      await recurringService.create(payload);
      toast.success("Modèle récurrent créé");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Création impossible");
      throw err;
    }
  };

  const handleUpdateTemplate = async (
    id: string,
    payload: RecurringTemplateUpdate
  ) => {
    try {
      await recurringService.update(id, payload);
      toast.success("Modèle récurrent mis à jour");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
      throw err;
    }
  };

  const handleBulkUpdateTemplate = async (
    id: string,
    payload: { start_date: string; end_date: string; amount: number }
  ) => {
    try {
      const res = await recurringService.bulkUpdate(id, payload);
      toast.success(`${res.updated_count} occurrence(s) mise(s) à jour`);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
      throw err;
    }
  };

  const handleBulkCancelTemplate = async (
    id: string,
    payload: { start_date: string; end_date: string }
  ) => {
    try {
      const res = await recurringService.bulkCancel(id, payload);
      toast.success(`${res.deleted_count} occurrence(s) annulée(s)`);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Annulation impossible");
      throw err;
    }
  };

  const handleLoadTemplateOccurrences = async (templateId: string) => {
    return recurringService.listOccurrences(templateId);
  };

  const handleBulkUpdateTemplateOccurrences = async (
    templateId: string,
    payload: {
      transaction_ids: string[];
      amount?: number;
      description?: string;
      account_id?: string;
      category_id?: string;
    }
  ) => {
    try {
      const res = await recurringService.bulkUpdateOccurrences(
        templateId,
        payload
      );
      toast.success(`${res.updated_count} occurrence(s) mise(s) à jour`);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Mise à jour impossible");
      throw err;
    }
  };

  const handleBulkDeleteTemplateOccurrences = async (
    templateId: string,
    transactionIds: string[]
  ) => {
    try {
      const res = await recurringService.bulkDeleteOccurrences(
        templateId,
        transactionIds
      );
      toast.success(
        `${res.deleted_count} occurrence(s) déplacée(s) vers la corbeille`
      );
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible");
      throw err;
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    try {
      await recurringService.remove(id);
      toast.success("Modèle récurrent supprimé");
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Suppression impossible");
    }
  };

  const handleExportPdf = async () => {
    try {
      await exportService.exportMonthlyPdf(year, month);
      toast.success("Rapport PDF téléchargé");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Export PDF impossible");
    }
  };

  const handleMergeBankTransaction = async (
    importedTxId: string,
    targetTxId: string
  ) => {
    try {
      await bankingService.mergeTransaction(importedTxId, targetTxId);
      toast.success(
        "Opération fusionnée avec le montant et la date de la banque"
      );
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Fusion impossible");
      throw err;
    }
  };

  const handleUnlinkBankTransaction = async (txId: string) => {
    try {
      await bankingService.unlinkTransaction(txId);
      toast.success(
        "Opération déliée de la banque (lancez une synchro si vous souhaitez réimporter l'écriture bancaire)"
      );
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action impossible");
    }
  };

  const handleSplitBankTransfer = async (txId: string) => {
    try {
      await bankingService.splitTransfer(txId);
      toast.success(
        "Les 2 opérations bancaires ont été séparées : vous pouvez maintenant les relier à votre opération Mimo"
      );
      await invalidateAll();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Séparation impossible"
      );
    }
  };

  return (
    <AppShell activePath="/timeline">
      <TimelineView
        isLoading={loadingTx || loadingAcc}
        year={year}
        month={month}
        onChangeMonth={(y, m) => {
          setYear(y);
          setMonth(m);
        }}
        transactions={transactions}
        allTransactions={allTransactions}
        templates={templates}
        accounts={accounts}
        categories={categories}
        onCreateTransaction={handleCreateTransaction}
        onUpdateTransaction={handleUpdateTransaction}
        onDeleteTransaction={handleDeleteTransaction}
        onValidateTransaction={handleValidateTransaction}
        onPostponeTransaction={handlePostponeTransaction}
        onCancelTransaction={handleCancelTransaction}
        onCreateTemplate={handleCreateTemplate}
        onUpdateTemplate={handleUpdateTemplate}
        onBulkUpdateTemplate={handleBulkUpdateTemplate}
        onBulkCancelTemplate={handleBulkCancelTemplate}
        onLoadTemplateOccurrences={handleLoadTemplateOccurrences}
        onBulkUpdateTemplateOccurrences={handleBulkUpdateTemplateOccurrences}
        onBulkDeleteTemplateOccurrences={handleBulkDeleteTemplateOccurrences}
        onDeleteTemplate={handleDeleteTemplate}
        onMergeBankTransaction={handleMergeBankTransaction}
        onSplitBankTransfer={handleSplitBankTransfer}
        onUnlinkBankTransaction={handleUnlinkBankTransaction}
        onExportPdf={handleExportPdf}
        defaultOpenCreate={searchParams.get("new") === "1"}
        initialAccountFilter={searchParams.get("account_id") || "ALL"}
        initialCategoryFilter={searchParams.get("category_id") || "ALL"}
      />
    </AppShell>
  );
}

export default function TimelinePage() {
  return (
    <Suspense fallback={null}>
      <TimelineContent />
    </Suspense>
  );
}
