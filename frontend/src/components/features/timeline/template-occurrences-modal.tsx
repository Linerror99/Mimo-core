"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Edit3, Layers, Repeat, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Modal } from "@/components/ui/modal";
import { AmountDisplay } from "@/components/shared/amount-display";
import { cn, formatDateFr } from "@/lib/utils";
import type { Account } from "@/types/account";
import type { Category } from "@/types/category";
import {
  TEMPLATE_FREQUENCY_LABELS,
  type RecurringTemplate,
} from "@/types/recurring-template";
import {
  TRANSACTION_STATE_LABELS,
  type Transaction,
  type TransactionState,
} from "@/types/transaction";
import type { BulkOccurrencesUpdatePayload } from "@/services/recurring-service";

interface TemplateOccurrencesModalProps {
  template: RecurringTemplate | null;
  onClose: () => void;
  fallbackTransactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  onLoadOccurrences?: (templateId: string) => Promise<Transaction[]>;
  onBulkUpdateOccurrences?: (
    templateId: string,
    payload: BulkOccurrencesUpdatePayload
  ) => Promise<void> | void;
  onBulkDeleteOccurrences?: (
    templateId: string,
    transactionIds: string[]
  ) => Promise<void> | void;
  onEditSingleOccurrence?: (tx: Transaction) => void;
}

type FilterTab = "all" | "upcoming" | "realized";

function stateVariant(state: TransactionState) {
  if (state === "REALIZED") return "success" as const;
  if (state === "PENDING") return "warning" as const;
  return "neutral" as const;
}

export function TemplateOccurrencesModal({
  template,
  onClose,
  fallbackTransactions,
  accounts,
  categories,
  onLoadOccurrences,
  onBulkUpdateOccurrences,
  onBulkDeleteOccurrences,
  onEditSingleOccurrence,
}: TemplateOccurrencesModalProps) {
  const [occurrences, setOccurrences] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editAmount, setEditAmount] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editAccountId, setEditAccountId] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [showEditPanel, setShowEditPanel] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const loadList = async (tpl: RecurringTemplate) => {
    if (onLoadOccurrences) {
      setLoading(true);
      try {
        const list = await onLoadOccurrences(tpl.id);
        setOccurrences(list);
      } finally {
        setLoading(false);
      }
    } else {
      const local = fallbackTransactions
        .filter((t) => !t.deleted_at && t.recurring_template_id === tpl.id)
        .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
      setOccurrences(local);
    }
  };

  useEffect(() => {
    if (!template) {
      setOccurrences([]);
      setSelectedIds([]);
      setShowEditPanel(false);
      setEditAmount("");
      setEditDescription("");
      setEditAccountId("");
      setEditCategoryId("");
      return;
    }
    setSelectedIds([]);
    setFilterTab("all");
    setShowEditPanel(false);
    setEditAmount("");
    setEditDescription("");
    setEditAccountId("");
    setEditCategoryId("");
    void loadList(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template?.id]);

  // Keep synced with fallbackTransactions when no loader callback is provided (e.g. unit tests)
  useEffect(() => {
    if (!template || onLoadOccurrences) return;
    const local = fallbackTransactions
      .filter((t) => !t.deleted_at && t.recurring_template_id === template.id)
      .sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
    setOccurrences(local);
  }, [fallbackTransactions, template, onLoadOccurrences]);

  const filtered = useMemo(() => {
    if (filterTab === "upcoming") {
      return occurrences.filter((t) => t.state !== "REALIZED");
    }
    if (filterTab === "realized") {
      return occurrences.filter((t) => t.state === "REALIZED");
    }
    return occurrences;
  }, [occurrences, filterTab]);

  const allVisibleSelected =
    filtered.length > 0 && filtered.every((t) => selectedIds.includes(t.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filtered.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((t) => t.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleApplyBulkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!template || selectedIds.length === 0 || !onBulkUpdateOccurrences) {
      return;
    }
    const payload: BulkOccurrencesUpdatePayload = {
      transaction_ids: selectedIds,
    };
    if (editAmount.trim() !== "") {
      const parsed = Number.parseFloat(editAmount);
      if (Number.isNaN(parsed) || parsed <= 0) return;
      payload.amount = Math.abs(parsed);
    }
    if (editDescription.trim() !== "") {
      payload.description = editDescription.trim();
    }
    if (editAccountId) {
      payload.account_id = editAccountId;
    }
    if (editCategoryId) {
      payload.category_id = editCategoryId;
    }
    if (
      payload.amount === undefined &&
      payload.description === undefined &&
      payload.account_id === undefined &&
      payload.category_id === undefined
    ) {
      return;
    }

    setBusy(true);
    try {
      await onBulkUpdateOccurrences(template.id, payload);
      setSelectedIds([]);
      setShowEditPanel(false);
      setEditAmount("");
      setEditDescription("");
      setEditAccountId("");
      setEditCategoryId("");
      await loadList(template);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!template || selectedIds.length === 0 || !onBulkDeleteOccurrences) {
      return;
    }
    setBusy(true);
    try {
      await onBulkDeleteOccurrences(template.id, selectedIds);
      setSelectedIds([]);
      setConfirmDeleteOpen(false);
      await loadList(template);
    } finally {
      setBusy(false);
    }
  };

  const templateCategories = useMemo(
    () =>
      template && template.type !== "TRANSFER"
        ? categories.filter((c) => c.type === template.type)
        : [],
    [categories, template]
  );

  return (
    <>
      <Modal
        open={Boolean(template)}
        onClose={onClose}
        title={template ? `Occurrences — ${template.name}` : "Occurrences"}
        description={
          template
            ? `${TEMPLATE_FREQUENCY_LABELS[template.frequency]} · Sélectionnez une ou plusieurs échéances pour les modifier ou les supprimer en lot.`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {template && (
          <div className="space-y-4">
            {/* Filter tabs + counters */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                {(
                  [
                    { id: "all", label: `Toutes (${occurrences.length})` },
                    {
                      id: "upcoming",
                      label: `À venir (${occurrences.filter((t) => t.state !== "REALIZED").length})`,
                    },
                    {
                      id: "realized",
                      label: `Réalisées (${occurrences.filter((t) => t.state === "REALIZED").length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterTab(tab.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-medium transition-colors",
                      filterTab === tab.id
                        ? "bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                        : "text-slate-600 dark:text-zinc-400"
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filtered.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="text-xs font-medium text-violet-600 hover:underline dark:text-violet-400"
                >
                  {allVisibleSelected
                    ? "Tout désélectionner"
                    : "Tout sélectionner"}
                </button>
              )}
            </div>

            {/* Selection bulk action bar */}
            {selectedIds.length > 0 && (
              <div
                data-testid="template-occurrences-bulk-bar"
                className="space-y-3 rounded-xl border border-violet-300/70 bg-violet-50/80 p-3 text-xs dark:border-violet-500/40 dark:bg-violet-500/15"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-violet-900 dark:text-violet-200">
                    <Layers className="h-3.5 w-3.5" />
                    <span>
                      {selectedIds.length} occurrence(s) sélectionnée(s)
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="text-[11px] font-medium underline opacity-80 hover:opacity-100"
                    >
                      Effacer
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onBulkUpdateOccurrences && (
                      <Button
                        size="sm"
                        variant={showEditPanel ? "primary" : "secondary"}
                        disabled={busy}
                        onClick={() => setShowEditPanel((prev) => !prev)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Modifier la sélection
                      </Button>
                    )}
                    {onBulkDeleteOccurrences && (
                      <Button
                        size="sm"
                        variant="danger-outline"
                        disabled={busy}
                        onClick={() => setConfirmDeleteOpen(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Supprimer ({selectedIds.length})
                      </Button>
                    )}
                  </div>
                </div>

                {showEditPanel && onBulkUpdateOccurrences && (
                  <form
                    onSubmit={handleApplyBulkUpdate}
                    className="grid grid-cols-1 gap-2.5 border-t border-violet-200/70 pt-3 dark:border-violet-500/30 sm:grid-cols-2"
                  >
                    <div>
                      <label
                        htmlFor="occ-bulk-amount"
                        className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                      >
                        Nouveau montant (€)
                      </label>
                      <input
                        id="occ-bulk-amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={editAmount}
                        onChange={(e) => setEditAmount(e.target.value)}
                        placeholder={String(Math.abs(Number(template.amount)))}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs dark:border-zinc-700 dark:bg-[#121215]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="occ-bulk-desc"
                        className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                      >
                        Nouveau libellé (optionnel)
                      </label>
                      <input
                        id="occ-bulk-desc"
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder={template.name}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-700 dark:bg-[#121215]"
                      />
                    </div>
                    {accounts.length > 0 && (
                      <div>
                        <label
                          htmlFor="occ-bulk-account"
                          className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                        >
                          Compte (optionnel)
                        </label>
                        <select
                          id="occ-bulk-account"
                          value={editAccountId}
                          onChange={(e) => setEditAccountId(e.target.value)}
                          className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-[#121215]"
                        >
                          <option value="">Ne pas changer</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {templateCategories.length > 0 && (
                      <div>
                        <label
                          htmlFor="occ-bulk-category"
                          className="mb-1 block text-[11px] font-medium text-slate-700 dark:text-zinc-300"
                        >
                          Catégorie (optionnel)
                        </label>
                        <select
                          id="occ-bulk-category"
                          value={editCategoryId}
                          onChange={(e) => setEditCategoryId(e.target.value)}
                          className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-zinc-700 dark:bg-[#121215]"
                        >
                          <option value="">Ne pas changer</option>
                          {templateCategories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="flex justify-end gap-2 sm:col-span-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setShowEditPanel(false)}
                      >
                        Annuler
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        disabled={
                          busy ||
                          (!editAmount.trim() &&
                            !editDescription.trim() &&
                            !editAccountId &&
                            !editCategoryId)
                        }
                      >
                        {busy
                          ? "Application..."
                          : `Appliquer à ${selectedIds.length} occurrence(s)`}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Occurrences list */}
            {loading ? (
              <div className="space-y-2 py-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-zinc-900"
                  />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-8 text-center dark:border-zinc-800">
                <Repeat className="mb-2 h-5 w-5 text-slate-400" />
                <p className="text-xs font-medium text-slate-600 dark:text-zinc-300">
                  Aucune occurrence dans cette vue.
                </p>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-400">
                    <tr>
                      <th className="w-9 px-3 py-2.5">
                        <input
                          type="checkbox"
                          aria-label="Tout sélectionner dans la récurrence"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAll}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-violet-600"
                        />
                      </th>
                      <th className="px-2 py-2.5">Date</th>
                      <th className="px-2 py-2.5">Libellé</th>
                      <th className="hidden px-2 py-2.5 sm:table-cell">État</th>
                      <th className="px-3 py-2.5 text-right">Montant</th>
                      {onEditSingleOccurrence && <th className="w-9 px-2 py-2.5" />}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                    {filtered.map((tx) => {
                      const checked = selectedIds.includes(tx.id);
                      const signedAmt =
                        tx.type === "EXPENSE" || tx.type === "TRANSFER"
                          ? -Math.abs(Number(tx.amount))
                          : Math.abs(Number(tx.amount));
                      const accLabel =
                        tx.account_name || accountById.get(tx.account_id)?.name;
                      return (
                        <tr
                          key={tx.id}
                          className={cn(
                            "transition-colors hover:bg-slate-50/70 dark:hover:bg-zinc-900/40",
                            checked && "bg-violet-500/[0.06]"
                          )}
                        >
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Sélectionner l'occurrence du ${formatDateFr(tx.transaction_date)}`}
                              checked={checked}
                              onChange={() => toggleOne(tx.id)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-violet-600"
                            />
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 font-mono text-[11px] text-slate-600 dark:text-zinc-300">
                            {formatDateFr(tx.transaction_date)}
                          </td>
                          <td className="px-2 py-2">
                            <p className="truncate font-medium text-slate-900 dark:text-zinc-100">
                              {tx.description}
                            </p>
                            {accLabel && (
                              <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                                {accLabel}
                              </p>
                            )}
                          </td>
                          <td className="hidden whitespace-nowrap px-2 py-2 sm:table-cell">
                            <Badge variant={stateVariant(tx.state)}>
                              {TRANSACTION_STATE_LABELS[tx.state]}
                            </Badge>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                            <AmountDisplay
                              amount={signedAmt}
                              signed={tx.type !== "TRANSFER"}
                              colored={tx.type !== "TRANSFER"}
                            />
                          </td>
                          {onEditSingleOccurrence && (
                            <td className="px-2 py-2 text-right">
                              <button
                                type="button"
                                aria-label={`Modifier l'occurrence du ${formatDateFr(tx.transaction_date)}`}
                                onClick={() => {
                                  onClose();
                                  onEditSingleOccurrence(tx);
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button type="button" variant="secondary" onClick={onClose}>
                Fermer
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
        loading={busy}
        title={`Supprimer ${selectedIds.length} occurrence(s) ?`}
        description="Les occurrences sélectionnées seront déplacées vers la corbeille sans supprimer le reste de la récurrence."
        confirmLabel="Déplacer vers la corbeille"
      />
    </>
  );
}
