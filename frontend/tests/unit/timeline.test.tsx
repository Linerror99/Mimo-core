import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TimelineView } from "@/components/features/timeline/timeline-view";
import type { Account } from "@/types/account";
import type { RecurringTemplate } from "@/types/recurring-template";
import type { Transaction } from "@/types/transaction";

const ACCOUNTS: Account[] = [
  {
    id: "acc-1",
    household_id: "h-1",
    name: "Compte Courant",
    type: "CHECKING",
    initial_balance: 1000,
    current_balance: 2500,
    currency: "EUR",
    is_active: true,
    closed_at: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const TRANSACTIONS: Transaction[] = [
  {
    id: "t-1",
    household_id: "h-1",
    account_id: "acc-1",
    category_id: null,
    destination_account_id: null,
    description: "Courses Biocoop",
    amount: 85.4,
    transaction_date: "2026-11-12",
    type: "EXPENSE",
    notes: null,
    state: "REALIZED",
    recurrence_frequency: "NONE",
    recurrence_end_date: null,
    parent_transaction_id: null,
    recurring_template_id: null,
    is_active: true,
    deleted_at: null,
    created_at: "2026-11-12T00:00:00Z",
    updated_at: "2026-11-12T00:00:00Z",
  },
  {
    id: "t-2",
    household_id: "h-1",
    account_id: "acc-1",
    category_id: null,
    destination_account_id: null,
    description: "Abonnement Fibre",
    amount: 39.99,
    transaction_date: "2026-11-19",
    type: "EXPENSE",
    notes: null,
    state: "PENDING",
    recurrence_frequency: "MONTHLY",
    recurrence_end_date: null,
    parent_transaction_id: null,
    recurring_template_id: "tpl-1",
    is_active: true,
    deleted_at: null,
    created_at: "2026-11-19T00:00:00Z",
    updated_at: "2026-11-19T00:00:00Z",
  },
];

describe("TimelineView — Filtres, États & Création", () => {
  it("affiche le skeleton pendant le chargement", () => {
    render(
      <TimelineView
        isLoading={true}
        year={2026}
        month={11}
        onChangeMonth={vi.fn()}
        transactions={[]}
        templates={[]}
        accounts={[]}
        categories={[]}
        onCreateTransaction={vi.fn()}
        onUpdateTransaction={vi.fn()}
        onDeleteTransaction={vi.fn()}
        onValidateTransaction={vi.fn()}
        onCreateTemplate={vi.fn()}
        onDeleteTemplate={vi.fn()}
      />
    );
    expect(screen.getByTestId("timeline-skeleton")).toBeInTheDocument();
  });

  it("filtre les transactions par recherche et permet de valider une échéance en attente", async () => {
    const user = userEvent.setup();
    const onValidate = vi.fn();

    render(
      <TimelineView
        isLoading={false}
        year={2026}
        month={11}
        onChangeMonth={vi.fn()}
        transactions={TRANSACTIONS}
        templates={[]}
        accounts={ACCOUNTS}
        categories={[]}
        onCreateTransaction={vi.fn()}
        onUpdateTransaction={vi.fn()}
        onDeleteTransaction={vi.fn()}
        onValidateTransaction={onValidate}
        onCreateTemplate={vi.fn()}
        onDeleteTemplate={vi.fn()}
      />
    );

    expect(screen.getByText("Courses Biocoop")).toBeInTheDocument();
    expect(screen.getByText("Abonnement Fibre")).toBeInTheDocument();
    expect(screen.getByTestId("pending-alert-banner")).toBeInTheDocument();

    const pendingRow = screen.getByText("Abonnement Fibre").closest("tr");
    expect(pendingRow).toHaveAttribute("data-state", "PENDING");
    expect(pendingRow?.className).toContain("border-l-amber-500");

    await user.type(
      screen.getByPlaceholderText(/rechercher par libellé/i),
      "Fibre"
    );
    expect(screen.queryByText("Courses Biocoop")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /valider abonnement fibre/i })
    );
    expect(onValidate).toHaveBeenCalledWith("t-2");
  });

  it("affiche le solde restant en fin de journée dans la liste et bascule en mode Calendrier", async () => {
    const user = userEvent.setup();

    render(
      <TimelineView
        isLoading={false}
        year={2026}
        month={11}
        onChangeMonth={vi.fn()}
        transactions={TRANSACTIONS}
        allTransactions={TRANSACTIONS}
        templates={[]}
        accounts={ACCOUNTS}
        categories={[]}
        onCreateTransaction={vi.fn()}
        onUpdateTransaction={vi.fn()}
        onDeleteTransaction={vi.fn()}
        onValidateTransaction={vi.fn()}
        onCreateTemplate={vi.fn()}
        onDeleteTemplate={vi.fn()}
      />
    );

    // 1000 - 85.40 = 914,60 € le 12 nov ; 914.60 - 39.99 = 874,61 € le 19 nov (1 badge par jour)
    expect(screen.getByTestId("day-balance-2026-11-12")).toHaveTextContent(
      /914,60/
    );
    expect(screen.getByTestId("day-balance-2026-11-19")).toHaveTextContent(
      /874,61/
    );

    // Passage en mode Calendrier
    await user.click(screen.getByRole("button", { name: /vue calendrier/i }));
    expect(screen.getByTestId("timeline-calendar-view")).toBeInTheDocument();

    // Clic sur le 19 novembre -> ouvre le panneau du jour avec la transaction et le solde fin de journée
    await user.click(screen.getByTestId("calendar-day-2026-11-19"));
    const panel = screen.getByTestId("calendar-day-panel");
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent("Abonnement Fibre");
    expect(panel).toHaveTextContent(/874,61/);
  });

  it("envoie un montant positif sur Actions en masse (corrige 422) et permet d'entrer dans une récurrence pour modifier/supprimer une sélection", async () => {
    const user = userEvent.setup();
    const onBulkUpdateTemplate = vi.fn().mockResolvedValue(undefined);
    const onBulkUpdateOcc = vi.fn().mockResolvedValue(undefined);
    const onBulkDeleteOcc = vi.fn().mockResolvedValue(undefined);

    const templates: RecurringTemplate[] = [
      {
        id: "tpl-maman",
        household_id: "h-1",
        name: "Maman",
        amount: 63,
        type: "EXPENSE",
        description: null,
        frequency: "MONTHLY",
        start_date: "2026-10-30",
        end_date: null,
        day_of_month: 30,
        day_of_week: null,
        custom_days: null,
        account_id: "acc-1",
        destination_account_id: null,
        category_id: null,
        is_active: "true",
        created_at: "2026-10-01T00:00:00Z",
        updated_at: null,
      },
    ];

    const occurrences: Transaction[] = [
      {
        id: "occ-1",
        household_id: "h-1",
        account_id: "acc-1",
        category_id: null,
        destination_account_id: null,
        description: "Maman",
        amount: -63,
        transaction_date: "2026-11-30",
        type: "EXPENSE",
        notes: null,
        state: "PROJECTED",
        recurrence_frequency: "MONTHLY",
        recurrence_end_date: null,
        parent_transaction_id: null,
        recurring_template_id: "tpl-maman",
        is_active: true,
        deleted_at: null,
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-10-01T00:00:00Z",
      },
      {
        id: "occ-2",
        household_id: "h-1",
        account_id: "acc-1",
        category_id: null,
        destination_account_id: null,
        description: "Maman",
        amount: -63,
        transaction_date: "2026-12-30",
        type: "EXPENSE",
        notes: null,
        state: "PROJECTED",
        recurrence_frequency: "MONTHLY",
        recurrence_end_date: null,
        parent_transaction_id: null,
        recurring_template_id: "tpl-maman",
        is_active: true,
        deleted_at: null,
        created_at: "2026-10-01T00:00:00Z",
        updated_at: "2026-10-01T00:00:00Z",
      },
    ];

    render(
      <TimelineView
        isLoading={false}
        year={2026}
        month={11}
        onChangeMonth={vi.fn()}
        transactions={occurrences}
        allTransactions={occurrences}
        templates={templates}
        accounts={ACCOUNTS}
        categories={[]}
        onCreateTransaction={vi.fn()}
        onUpdateTransaction={vi.fn()}
        onDeleteTransaction={vi.fn()}
        onValidateTransaction={vi.fn()}
        onCreateTemplate={vi.fn()}
        onBulkUpdateTemplate={onBulkUpdateTemplate}
        onBulkUpdateTemplateOccurrences={onBulkUpdateOcc}
        onBulkDeleteTemplateOccurrences={onBulkDeleteOcc}
        onDeleteTemplate={vi.fn()}
      />
    );

    // 1. Onglet Récurrences -> Actions en masse -> doit envoyer amount POSITIF (70, pas -70)
    await user.click(screen.getByRole("button", { name: /récurrences \(1\)/i }));
    await user.click(screen.getByRole("button", { name: /actions pour maman/i }));
    await user.click(screen.getByRole("menuitem", { name: /actions en masse/i }));

    const bulkDialog = screen.getByRole("dialog", {
      name: /actions en masse — maman/i,
    });
    const amountInput = within(bulkDialog).getByLabelText(/nouveau montant/i);
    await user.clear(amountInput);
    await user.type(amountInput, "70");
    await user.click(
      within(bulkDialog).getByRole("button", { name: /appliquer le montant/i })
    );

    expect(onBulkUpdateTemplate).toHaveBeenCalledWith(
      "tpl-maman",
      expect.objectContaining({ amount: 70 })
    );

    // 2. Clic sur la carte de récurrence -> ouvre la liste des occurrences, sélectionne les 2 et modifie
    await user.click(
      screen.getByRole("button", { name: /voir les occurrences/i })
    );
    const occDialog = screen.getByRole("dialog", {
      name: /occurrences — maman/i,
    });

    await user.click(
      within(occDialog).getByRole("checkbox", {
        name: /tout sélectionner dans la récurrence/i,
      })
    );
    expect(
      within(occDialog).getByTestId("template-occurrences-bulk-bar")
    ).toHaveTextContent(/2 occurrence\(s\) sélectionnée\(s\)/i);

    await user.click(
      within(occDialog).getByRole("button", { name: /modifier la sélection/i })
    );
    await user.type(
      within(occDialog).getByLabelText(/nouveau montant/i),
      "80"
    );
    await user.click(
      within(occDialog).getByRole("button", { name: /appliquer à 2 occurrence/i })
    );

    expect(onBulkUpdateOcc).toHaveBeenCalledWith("tpl-maman", {
      transaction_ids: ["occ-1", "occ-2"],
      amount: 80,
    });

    // 3. Re-sélectionner et supprimer en masse
    await user.click(
      within(occDialog).getByRole("checkbox", {
        name: /tout sélectionner dans la récurrence/i,
      })
    );
    await user.click(
      within(occDialog).getByRole("button", { name: /supprimer \(2\)/i })
    );
    const confirmDialog = screen.getByRole("dialog", {
      name: /supprimer 2 occurrence\(s\)/i,
    });
    await user.click(
      within(confirmDialog).getByRole("button", {
        name: /déplacer vers la corbeille/i,
      })
    );

    expect(onBulkDeleteOcc).toHaveBeenCalledWith("tpl-maman", [
      "occ-1",
      "occ-2",
    ]);
  });

  it("filtre les récurrences par recherche (nom ou montant) et fréquence", async () => {
    const user = userEvent.setup();
    const templates: RecurringTemplate[] = [
      {
        id: "tpl-loyer",
        household_id: "h-1",
        name: "Loyer Cherbourg",
        amount: 420,
        type: "EXPENSE",
        description: null,
        frequency: "MONTHLY",
        start_date: "2027-03-05",
        end_date: null,
        day_of_month: 5,
        day_of_week: null,
        custom_days: null,
        account_id: "acc-1",
        destination_account_id: null,
        category_id: null,
        is_active: "true",
        created_at: "2026-10-01T00:00:00Z",
        updated_at: null,
      },
      {
        id: "tpl-anniv",
        household_id: "h-1",
        name: "Papa Anniversaire",
        amount: 70,
        type: "EXPENSE",
        description: null,
        frequency: "YEARLY",
        start_date: "2027-09-01",
        end_date: null,
        day_of_month: 1,
        day_of_week: null,
        custom_days: null,
        account_id: "acc-1",
        destination_account_id: null,
        category_id: null,
        is_active: "true",
        created_at: "2026-10-01T00:00:00Z",
        updated_at: null,
      },
    ];

    render(
      <TimelineView
        isLoading={false}
        year={2026}
        month={11}
        onChangeMonth={vi.fn()}
        transactions={[]}
        allTransactions={[]}
        templates={templates}
        accounts={ACCOUNTS}
        categories={[]}
        onCreateTransaction={vi.fn()}
        onUpdateTransaction={vi.fn()}
        onDeleteTransaction={vi.fn()}
        onValidateTransaction={vi.fn()}
        onCreateTemplate={vi.fn()}
        onDeleteTemplate={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: /récurrences \(2\)/i }));
    const searchInput = screen.getByLabelText(/rechercher une récurrence/i);

    await user.type(searchInput, "420");
    expect(screen.getByText("Loyer Cherbourg")).toBeInTheDocument();
    expect(screen.queryByText("Papa Anniversaire")).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.selectOptions(
      screen.getByLabelText(/filtrer les récurrences par fréquence/i),
      "YEARLY"
    );
    expect(screen.queryByText("Loyer Cherbourg")).not.toBeInTheDocument();
    expect(screen.getByText("Papa Anniversaire")).toBeInTheDocument();
  });
});
