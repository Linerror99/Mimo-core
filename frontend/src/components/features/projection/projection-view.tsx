"use client";

import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { AmountDisplay } from "@/components/shared/amount-display";
import { cn, formatMonthLabel } from "@/lib/utils";
import type { Account } from "@/types/account";
import type { MonthlyProjection } from "@/types/projection";

export type ProjectionHorizonMonths = 3 | 6 | 12 | 36 | 60 | "custom";

interface ProjectionViewProps {
  isLoading: boolean;
  horizonMonths: ProjectionHorizonMonths;
  onChangeHorizon: (months: ProjectionHorizonMonths) => void;
  customStartDate?: string;
  customEndDate?: string;
  onChangeCustomRange?: (startDate: string, endDate: string) => void;
  excludeFutureIncome?: boolean;
  onToggleExcludeFutureIncome?: (exclude: boolean) => void;
  projections: MonthlyProjection[];
  accounts?: Account[];
}

const HORIZONS: Array<{ months: ProjectionHorizonMonths; label: string }> = [
  { months: 3, label: "3 mois" },
  { months: 6, label: "6 mois" },
  { months: 12, label: "1 an" },
  { months: 36, label: "3 ans" },
  { months: 60, label: "5 ans" },
  { months: "custom", label: "Personnalisé" },
];

export function ProjectionSkeleton() {
  return (
    <div data-testid="projection-skeleton" className="space-y-6">
      <div className="flex justify-between">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-9 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-80 rounded-xl" />
    </div>
  );
}

export function ProjectionView({
  isLoading,
  horizonMonths,
  onChangeHorizon,
  customStartDate = "",
  customEndDate = "",
  onChangeCustomRange,
  excludeFutureIncome = false,
  onToggleExcludeFutureIncome,
  projections,
}: ProjectionViewProps) {
  const [balanceDisplayMode, setBalanceDisplayMode] = useState<
    "before_salary" | "end_of_month"
  >("before_salary");

  const stats = useMemo(() => {
    if (projections.length === 0) {
      return {
        finalBalance: 0,
        finalMinBalance: 0,
        minTreasury: 0,
        deficitMonths: 0,
        avgMonthlyNet: 0,
      };
    }
    const lastProj = projections[projections.length - 1];
    const finalBalance = Number(lastProj?.balance ?? 0);
    const finalMinBalance = Number(
      lastProj?.min_balance ?? lastProj?.balance ?? 0
    );
    let minTreasury = Infinity;
    let deficitMonths = 0;
    let totalNet = 0;

    for (const p of projections) {
      const treasury = Number(
        p.min_treasury_balance ?? p.treasury_balance ?? p.balance
      );
      if (treasury < minTreasury) minTreasury = treasury;
      const net = Number(p.income) - Math.abs(Number(p.expense));
      totalNet += net;
      if (net < 0 || treasury < 0) deficitMonths++;
    }

    return {
      finalBalance,
      finalMinBalance,
      minTreasury: minTreasury === Infinity ? 0 : minTreasury,
      deficitMonths,
      avgMonthlyNet: totalNet / projections.length,
    };
  }, [projections]);

  if (isLoading) return <ProjectionSkeleton />;

  const chartData = projections.map((p) => {
    const useBeforeSalary = balanceDisplayMode === "before_salary";
    return {
      label: formatMonthLabel(p.month, p.year),
      Patrimoine: Math.round(
        Number(useBeforeSalary ? (p.min_balance ?? p.balance) : p.balance)
      ),
      Trésorerie: Math.round(
        Number(
          useBeforeSalary
            ? (p.min_treasury_balance ?? p.treasury_balance ?? p.balance)
            : (p.treasury_balance ?? p.balance)
        )
      ),
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            Projections financières
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            Anticipez l&apos;évolution de votre patrimoine et détectez les tensions
            de trésorerie jusqu&apos;à 5 ans.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            {HORIZONS.map((h) => (
              <button
                key={h.months}
                type="button"
                onClick={() => onChangeHorizon(h.months)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                  horizonMonths === h.months
                    ? "bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-slate-600 dark:text-zinc-400"
                )}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Projection Options Bar: Custom Dates + Before-Salary / No-Future-Income Controls */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-zinc-800 dark:bg-[#121215]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
              Mode de solde :
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setBalanceDisplayMode("before_salary")}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  balanceDisplayMode === "before_salary"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-slate-600 dark:text-zinc-400"
                )}
              >
                Avant salaire (point bas)
              </button>
              <button
                type="button"
                onClick={() => setBalanceDisplayMode("end_of_month")}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  balanceDisplayMode === "end_of_month"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-zinc-800 dark:text-zinc-50"
                    : "text-slate-600 dark:text-zinc-400"
                )}
              >
                Fin de mois
              </button>
            </div>
          </div>

          {onToggleExcludeFutureIncome && (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={excludeFutureIncome}
                onChange={(e) => onToggleExcludeFutureIncome(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500 dark:border-zinc-700 dark:bg-zinc-900"
              />
              Sans revenus futurs (solde actuel uniquement)
            </label>
          )}
        </div>

        {horizonMonths === "custom" && onChangeCustomRange && (
          <div className="flex flex-wrap items-end gap-3 border-t border-slate-100 pt-3 dark:border-zinc-800/80">
            <div className="flex items-center gap-1.5 text-xs font-medium text-violet-700 dark:text-violet-300">
              <CalendarRange className="h-4 w-4" />
              Période personnalisée :
            </div>
            <div>
              <label
                htmlFor="proj-start-date"
                className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-zinc-400"
              >
                Du
              </label>
              <input
                id="proj-start-date"
                type="date"
                value={customStartDate}
                onChange={(e) =>
                  onChangeCustomRange(e.target.value, customEndDate)
                }
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              />
            </div>
            <div>
              <label
                htmlFor="proj-end-date"
                className="mb-1 block text-[11px] font-medium text-slate-500 dark:text-zinc-400"
              >
                Au
              </label>
              <input
                id="proj-end-date"
                type="date"
                value={customEndDate}
                min={customStartDate || undefined}
                onChange={(e) =>
                  onChangeCustomRange(customStartDate, e.target.value)
                }
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Astuce : choisissez une date de fin avant votre jour de paie (ex.
              le 25) pour exclure le salaire de fin de mois.
            </p>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                {balanceDisplayMode === "before_salary"
                  ? "Solde fin d'horizon (avant salaire)"
                  : "Solde fin d'horizon"}
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-2xl font-semibold text-slate-900 dark:text-zinc-50">
              <AmountDisplay
                amount={
                  balanceDisplayMode === "before_salary"
                    ? stats.finalMinBalance
                    : stats.finalBalance
                }
              />
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              {balanceDisplayMode === "before_salary" ? (
                <>
                  Après salaire fin de mois :{" "}
                  <AmountDisplay amount={stats.finalBalance} />
                </>
              ) : (
                <>
                  Flux net moyen :{" "}
                  <AmountDisplay amount={stats.avgMonthlyNet} signed colored />{" "}
                  / mois
                </>
              )}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Point bas trésorerie
              </span>
              <TrendingDown className="h-4 w-4 text-slate-400" />
            </div>
            <p className="mt-2 text-2xl font-semibold">
              <AmountDisplay amount={stats.minTreasury} colored />
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Minimum observé sur la période
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Mois déficitaires
              </span>
              {stats.deficitMonths > 0 ? (
                <AlertTriangle className="h-4 w-4 text-rose-500" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              )}
            </div>
            <p
              data-testid="deficit-months-count"
              className={cn(
                "mt-2 font-mono text-2xl font-semibold tabular-money",
                stats.deficitMonths > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400"
              )}
            >
              {stats.deficitMonths}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Sur {projections.length} mois projetés
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Chart */}
      {projections.length === 0 ? (
        <EmptyState
          icon={<TrendingUp className="h-5 w-5" />}
          title="Aucune donnée de projection"
          description="Ajoutez vos revenus et charges récurrents dans la Timeline pour générer vos courbes."
        />
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                {balanceDisplayMode === "before_salary"
                  ? "Évolution réelle (point bas avant salaire)"
                  : "Évolution du patrimoine & de la trésorerie (fin de mois)"}
              </CardTitle>
              <Badge variant="info">
                {horizonMonths === "custom"
                  ? `${projections.length} mois`
                  : `${horizonMonths} mois`}
              </Badge>
            </CardHeader>
            <CardContent>
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="mimoPat" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="5%"
                          stopColor="#7C3AED"
                          stopOpacity={0.28}
                        />
                        <stop
                          offset="95%"
                          stopColor="#7C3AED"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(148,163,184,0.2)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#94A3B8" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: "#94A3B8" }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#18181B",
                        borderColor: "#27272A",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#FAFAFA",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="Patrimoine"
                      stroke="#7C3AED"
                      strokeWidth={2}
                      fill="url(#mimoPat)"
                    />
                    <Area
                      type="monotone"
                      dataKey="Trésorerie"
                      stroke="#10B981"
                      strokeWidth={1.75}
                      fill="none"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          {/* Monthly Breakdown Table */}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Détail mensuel</CardTitle>
            </CardHeader>
            <div className="max-h-[540px] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-400">
                    <th className="px-4 py-3">Mois</th>
                    <th className="px-4 py-3 text-right">Revenus</th>
                    <th className="px-4 py-3 text-right">Dépenses</th>
                    <th className="px-4 py-3 text-right">Flux net</th>
                    <th className="px-4 py-3 text-right">
                      Point bas (avant salaire)
                    </th>
                    <th className="px-4 py-3 text-right">Solde fin de mois</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {projections.map((p) => {
                    const net = Number(p.income) - Math.abs(Number(p.expense));
                    const minBal = Number(p.min_balance ?? p.balance);
                    return (
                      <tr
                        key={`${p.year}-${p.month}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-zinc-900/40"
                      >
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900 dark:text-zinc-100">
                          {formatMonthLabel(p.month, p.year)}
                          {net < 0 && (
                            <Badge variant="danger" className="ml-2">
                              Déficit
                            </Badge>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <AmountDisplay
                            amount={Number(p.income)}
                            signed
                            className="text-emerald-600 dark:text-emerald-400"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <AmountDisplay
                            amount={-Math.abs(Number(p.expense))}
                            signed
                            className="text-rose-600 dark:text-rose-400"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-medium">
                          <AmountDisplay amount={net} signed colored />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">
                          <AmountDisplay amount={minBal} colored />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-900 dark:text-zinc-50">
                          <AmountDisplay amount={Number(p.balance)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
