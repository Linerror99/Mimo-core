import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ProjectsView } from "@/components/features/projects/projects-view";
import { GoalsView } from "@/components/features/goals/goals-view";
import type { Goal } from "@/types/goal";
import type { Project, ProjectDetail, ProjectSimulation } from "@/types/project";

const SAMPLE_PROJECT: Project = {
  id: "p-1",
  household_id: "h-1",
  created_by: "u-1",
  name: "Voyage Japon",
  description: "2 semaines Tokyo / Kyoto",
  color: "#7c3aed",
  icon: "Plane",
  status: "DRAFT",
  total_budget: 4000,
  total_planned_amount: 3500,
  items_count: 1,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
};

const SAMPLE_DETAIL: ProjectDetail = {
  ...SAMPLE_PROJECT,
  items: [
    {
      id: "it-1",
      project_id: "p-1",
      name: "Billets A/R",
      amount: 1400,
      planned_date: "2027-04-01",
      account_id: "acc-1",
      created_at: "2026-10-01T00:00:00Z",
      updated_at: "2026-10-01T00:00:00Z",
    },
  ],
};

const SAMPLE_SIMULATION: ProjectSimulation = {
  project_id: "p-1",
  project_name: "Voyage Japon",
  is_viable: true,
  status: "DRAFT",
  total_cost: 3500,
  current_balance: 10000,
  projected_min_balance_baseline: 9000,
  projected_min_balance_whatif: 5500,
  warnings: [],
  timeline: [
    {
      date: "2027-04-01",
      baseline_balance: 9000,
      whatif_balance: 5500,
      impact: -3500,
      accounts: {},
    },
  ],
};

const SAMPLE_GOALS: Goal[] = [
  {
    id: "g-1",
    household_id: null,
    user_id: "u-1",
    created_by: "u-1",
    name: "Épargne de précaution",
    description: "Matelas 6 mois",
    target_amount: 10000,
    current_amount: 6000,
    monthly_contribution: 250,
    progress_percentage: 60,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

describe("ProjectsView & GoalsView — Pages séparées avec dispositions d'origine", () => {
  it("affiche la vue dédiée d'un projet (Dépenses + onglet Simulation What-If) et permet de valider", async () => {
    const user = userEvent.setup();
    const onCommit = vi.fn();

    render(
      <ProjectsView
        isLoading={false}
        projects={[SAMPLE_PROJECT]}
        selectedProject={SAMPLE_DETAIL}
        simulation={SAMPLE_SIMULATION}
        accounts={[]}
        categories={[]}
        onSelectProject={vi.fn()}
        onCreateProject={vi.fn()}
        onUpdateProject={vi.fn()}
        onDeleteProject={vi.fn()}
        onDuplicateProject={vi.fn()}
        onAddProjectItem={vi.fn()}
        onUpdateProjectItem={vi.fn()}
        onDeleteProjectItem={vi.fn()}
        onCommitProject={onCommit}
        onRollbackProject={vi.fn()}
      />
    );

    expect(screen.getByText("Billets A/R")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /simulation what-if/i })
    );
    expect(screen.getByTestId("whatif-simulation-panel")).toBeInTheDocument();
    expect(screen.getByText(/projet viable financièrement/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /valider et intégrer au budget/i })
    );
    expect(onCommit).toHaveBeenCalledWith("p-1");
  });

  it("affiche la page dédiée Objectifs d'épargne avec détails & versements", async () => {
    const user = userEvent.setup();
    const onSelectDetail = vi.fn();

    render(
      <GoalsView
        isLoading={false}
        goals={SAMPLE_GOALS}
        accounts={[]}
        safeToSpend={null}
        onSelectGoalForDetail={onSelectDetail}
        onCreateGoal={vi.fn()}
        onUpdateGoal={vi.fn()}
        onDeleteGoal={vi.fn()}
      />
    );

    expect(screen.getByText("Épargne de précaution")).toBeInTheDocument();
    await user.click(screen.getByText("Épargne de précaution"));
    expect(onSelectDetail).toHaveBeenCalledWith(SAMPLE_GOALS[0]);
    expect(screen.getByText(/historique des versements/i)).toBeInTheDocument();
  });

  it("affiche la jauge réalisées/prévues sur Projets et n'autorise l'archivage qu'à 100 % avec onglet Archivés", async () => {
    const user = userEvent.setup();
    const onArchiveProject = vi.fn();
    const onUnarchiveProject = vi.fn();

    const projects: Project[] = [
      {
        ...SAMPLE_PROJECT,
        id: "p-partial",
        name: "Voyage Montpellier",
        status: "COMMITTED",
        total_budget: 1200,
        total_planned_amount: 558,
        realized_amount: 279,
        progress_percentage: 50,
        is_completed: false,
        archived_at: null,
      },
      {
        ...SAMPLE_PROJECT,
        id: "p-done",
        name: "Rolex Paris 2026",
        status: "COMMITTED",
        total_budget: 400,
        total_planned_amount: 162,
        realized_amount: 162,
        progress_percentage: 100,
        is_completed: true,
        archived_at: null,
      },
      {
        ...SAMPLE_PROJECT,
        id: "p-arch",
        name: "Ancien Voyage",
        status: "COMPLETED",
        total_budget: 500,
        total_planned_amount: 500,
        realized_amount: 500,
        progress_percentage: 100,
        is_completed: true,
        archived_at: "2026-11-01T10:00:00Z",
      },
    ];

    render(
      <ProjectsView
        isLoading={false}
        projects={projects}
        selectedProject={null}
        simulation={null}
        accounts={[]}
        categories={[]}
        onSelectProject={vi.fn()}
        onCreateProject={vi.fn()}
        onUpdateProject={vi.fn()}
        onDeleteProject={vi.fn()}
        onDuplicateProject={vi.fn()}
        onAddProjectItem={vi.fn()}
        onUpdateProjectItem={vi.fn()}
        onDeleteProjectItem={vi.fn()}
        onCommitProject={vi.fn()}
        onRollbackProject={vi.fn()}
        onArchiveProject={onArchiveProject}
        onUnarchiveProject={onUnarchiveProject}
      />
    );

    // Onglet Actifs : 2 projets visibles, jauge 50% (279 / 558) et 100% (162 / 162)
    expect(screen.getByText("Voyage Montpellier")).toBeInTheDocument();
    expect(screen.getByText("Rolex Paris 2026")).toBeInTheDocument();
    expect(screen.queryByText("Ancien Voyage")).not.toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();

    // Projet à 50 % -> PAS d'option Archiver
    await user.click(
      screen.getByRole("button", { name: /actions pour voyage montpellier/i })
    );
    expect(
      screen.queryByRole("menuitem", { name: /^archiver$/i })
    ).not.toBeInTheDocument();

    // Projet à 100 % -> option Archiver présente et appelle onArchiveProject
    await user.click(
      screen.getByRole("button", { name: /actions pour rolex paris 2026/i })
    );
    await user.click(screen.getByRole("menuitem", { name: /^archiver$/i }));
    expect(onArchiveProject).toHaveBeenCalledWith("p-done");

    // Onglet Archivés -> affiche Ancien Voyage + option Désarchiver
    await user.click(screen.getByRole("button", { name: /archivés \(1\)/i }));
    expect(screen.getByText("Ancien Voyage")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /actions pour ancien voyage/i })
    );
    await user.click(screen.getByRole("menuitem", { name: /désarchiver/i }));
    expect(onUnarchiveProject).toHaveBeenCalledWith("p-arch");
  });

  it("n'autorise l'archivage des objectifs qu'à 100 % et permet de consulter/désarchiver dans Archivés", async () => {
    const user = userEvent.setup();
    const onArchiveGoal = vi.fn();
    const onUnarchiveGoal = vi.fn();

    const goals: Goal[] = [
      SAMPLE_GOALS[0], // 60% -> non archivable
      {
        ...SAMPLE_GOALS[0],
        id: "g-done",
        name: "MacBook Pro",
        target_amount: 1000,
        current_amount: 1000,
        progress_percentage: 100,
        is_completed: true,
        archived_at: null,
      },
      {
        ...SAMPLE_GOALS[0],
        id: "g-arch",
        name: "Ancien Objectif",
        target_amount: 500,
        current_amount: 500,
        progress_percentage: 100,
        is_completed: true,
        archived_at: "2026-10-15T10:00:00Z",
      },
    ];

    render(
      <GoalsView
        isLoading={false}
        goals={goals}
        accounts={[]}
        safeToSpend={null}
        onCreateGoal={vi.fn()}
        onUpdateGoal={vi.fn()}
        onDeleteGoal={vi.fn()}
        onArchiveGoal={onArchiveGoal}
        onUnarchiveGoal={onUnarchiveGoal}
      />
    );

    // 60 % -> pas d'option Archiver
    await user.click(
      screen.getByRole("button", {
        name: /actions pour épargne de précaution/i,
      })
    );
    expect(
      screen.queryByRole("menuitem", { name: /^archiver$/i })
    ).not.toBeInTheDocument();

    // 100 % -> Archiver disponible
    await user.click(
      screen.getByRole("button", { name: /actions pour macbook pro/i })
    );
    await user.click(screen.getByRole("menuitem", { name: /^archiver$/i }));
    expect(onArchiveGoal).toHaveBeenCalledWith("g-done");

    // Onglet Archivés -> Désarchiver
    await user.click(screen.getByRole("button", { name: /archivés \(1\)/i }));
    expect(screen.getByText("Ancien Objectif")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: /actions pour ancien objectif/i })
    );
    await user.click(screen.getByRole("menuitem", { name: /désarchiver/i }));
    expect(onUnarchiveGoal).toHaveBeenCalledWith("g-arch");
  });
});
