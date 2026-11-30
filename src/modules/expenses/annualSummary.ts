import dayjs from "dayjs";
import {
  Lease,
  OneOffExpense,
  Property,
  RecurringExpense,
  Room,
} from "@/modules/properties/types";
import { getMonthlyRentForDate } from "@/modules/properties/calculations";

export interface AnnualPropertySummary {
  property: Property;
  year: number;
  rentalIncome: number;
  monthlyRent: number;
  oneOffExpenses: number;
  oneOffDeductible: number;
  oneOffNonDeductible: number;
  fixedAnnualized: number;
  fixedDeductibleAnnualized: number;
  fixedForecastAfterPayments: number;
  fixedDeductibleForecastAfterPayments: number;
  totalExpenses: number;
  deductibleExpenses: number;
  nonDeductibleExpenses: number;
  remainingMargin: number;
  netProfit: number;
  expenseRatioPct: number;
}

export interface ExpenseDuplicateAlert {
  expenseIds: string[];
  propertyId: string;
  date: string;
  amount: number;
  description: string;
}

export interface RecurringPaymentMatch {
  recurringExpenseId: string;
  oneOffExpenseId: string;
}

export function getAnnualRentalIncome(params: {
  property: Property;
  leases: Lease[];
  rooms?: Room[];
  year: number;
  asOf?: string;
}): number {
  const { property, leases, year } = params;
  const yearStart = dayjs(`${year}-01-01`);
  const today = dayjs(params.asOf ?? new Date());
  const yearEnd = yearStart.endOf("year");
  const lastDay = yearEnd.isAfter(today, "day") ? today : yearEnd;
  if (lastDay.isBefore(yearStart, "day")) return 0;

  let income = 0;
  for (
    let date = yearStart;
    !date.isAfter(lastDay, "day");
    date = date.add(1, "day")
  ) {
    const activeLeases = leases.filter((lease) => {
      if (!lease.startDate || !dayjs(lease.startDate).isValid()) return false;
      const start = dayjs(lease.startDate);
      const end = lease.endDate ? dayjs(lease.endDate) : null;
      return (
        !date.isBefore(start, "day") &&
        (!end || !end.isValid() || !date.isAfter(end, "day"))
      );
    });

    const selectedLeases =
      property.rentalMode === "PER_ROOM"
        ? Array.from(
            activeLeases
              .filter((lease) => Boolean(lease.roomId))
              .reduce((byRoom, lease) => {
                const current = byRoom.get(lease.roomId!);
                if (
                  !current ||
                  dayjs(lease.startDate).isAfter(dayjs(current.startDate))
                ) {
                  byRoom.set(lease.roomId!, lease);
                }
                return byRoom;
              }, new Map<string, Lease>())
              .values(),
          )
        : [
            activeLeases
              .filter((lease) => !lease.roomId)
              .sort((a, b) => dayjs(b.startDate).diff(dayjs(a.startDate)))[0],
          ].filter((lease): lease is Lease => Boolean(lease));

    for (const lease of selectedLeases) {
      income += getMonthlyRentForDate(lease, date) / date.daysInMonth();
    }
  }

  return income;
}

export function getRecurringAnnualAmount(expense: RecurringExpense): number {
  switch (expense.periodicity) {
    case "monthly":
      return expense.amount * 12;
    case "quarterly":
      return expense.amount * 4;
    case "yearly":
      return expense.amount;
    default:
      return expense.amount;
  }
}

function normalizedText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function findPossibleDuplicateExpenses(
  expenses: OneOffExpense[],
): ExpenseDuplicateAlert[] {
  const groups = new Map<string, OneOffExpense[]>();
  for (const expense of expenses) {
    if (!expense.date || !dayjs(expense.date).isValid()) continue;
    const key = [
      expense.propertyId,
      dayjs(expense.date).format("YYYY-MM-DD"),
      Number(expense.amount).toFixed(2),
      normalizedText(expense.description || ""),
    ].join("|");
    const group = groups.get(key) ?? [];
    group.push(expense);
    groups.set(key, group);
  }

  return Array.from(groups.values())
    .filter((group) => group.length > 1)
    .map((group) => ({
      expenseIds: group.map((expense) => expense.id),
      propertyId: group[0].propertyId,
      date: group[0].date,
      amount: group[0].amount,
      description: group[0].description,
    }));
}

export function findRecurringPaymentMatches(params: {
  recurringExpenses: RecurringExpense[];
  oneOffExpenses: OneOffExpense[];
  year: number;
}): RecurringPaymentMatch[] {
  const matches: RecurringPaymentMatch[] = [];
  const usedOneOffIds = new Set<string>();
  const typeTerms: Record<RecurringExpense["type"], string[]> = {
    community: ["comunidad"],
    ibi: ["ibi", "contribucion"],
    insurance: ["seguro"],
    garbage: ["basura", "residuos"],
    adminFee: ["gestion", "administracion"],
    other: [],
  };

  for (const recurring of params.recurringExpenses) {
    const terms = [
      ...typeTerms[recurring.type],
      ...(recurring.notes ? [normalizedText(recurring.notes)] : []),
    ].filter(Boolean);
    const candidates = params.oneOffExpenses.filter((oneOff) => {
      if (
        usedOneOffIds.has(oneOff.id) ||
        oneOff.propertyId !== recurring.propertyId ||
        Number(oneOff.amount).toFixed(2) !==
          Number(recurring.amount).toFixed(2) ||
        !oneOff.date ||
        !dayjs(oneOff.date).isValid() ||
        dayjs(oneOff.date).year() !== params.year
      ) {
        return false;
      }

      const description = normalizedText(oneOff.description || "");
      const matchesDescription = terms.some((term) =>
        description.includes(term),
      );
      const nearDueDate = recurring.nextDueDate
        ? Math.abs(
            dayjs(oneOff.date).diff(dayjs(recurring.nextDueDate), "day"),
          ) <= 14
        : false;
      return matchesDescription || nearDueDate;
    });

    for (const candidate of candidates) {
      usedOneOffIds.add(candidate.id);
      matches.push({
        recurringExpenseId: recurring.id,
        oneOffExpenseId: candidate.id,
      });
    }
  }

  return matches;
}

export function getAnnualPropertySummary(params: {
  property: Property;
  leases: Lease[];
  rooms?: Room[];
  oneOffExpenses: OneOffExpense[];
  recurringExpenses: RecurringExpense[];
  year: number;
  asOf?: string;
}): AnnualPropertySummary {
  const { property, year } = params;
  const yearExpenses = params.oneOffExpenses.filter(
    (expense) =>
      expense.propertyId === property.id &&
      expense.date &&
      dayjs(expense.date).isValid() &&
      dayjs(expense.date).year() === year,
  );
  const recurring =
    year === dayjs(params.asOf ?? new Date()).year()
      ? params.recurringExpenses.filter(
          (expense) => expense.propertyId === property.id,
        )
      : [];
  const propertyLeases = params.leases.filter(
    (lease) => lease.propertyId === property.id,
  );
  const rentalIncome = getAnnualRentalIncome({
    property,
    leases: propertyLeases,
    rooms: params.rooms,
    year,
    asOf: params.asOf,
  });
  const oneOffExpenses = yearExpenses.reduce(
    (total, expense) => total + expense.amount,
    0,
  );
  const oneOffDeductible = yearExpenses
    .filter((expense) => expense.isDeductible !== false)
    .reduce((total, expense) => total + expense.amount, 0);
  const oneOffNonDeductible = oneOffExpenses - oneOffDeductible;
  const recurringPaymentMatches = findRecurringPaymentMatches({
    recurringExpenses: recurring,
    oneOffExpenses: yearExpenses,
    year,
  });
  const matchedByRecurring = new Map<string, number>();
  for (const match of recurringPaymentMatches) {
    const expense = yearExpenses.find(
      (candidate) => candidate.id === match.oneOffExpenseId,
    );
    if (expense) {
      matchedByRecurring.set(
        match.recurringExpenseId,
        (matchedByRecurring.get(match.recurringExpenseId) ?? 0) +
          expense.amount,
      );
    }
  }

  const fixedAnnualized = recurring.reduce(
    (total, expense) => total + getRecurringAnnualAmount(expense),
    0,
  );
  const fixedDeductibleAnnualized = recurring
    .filter((expense) => expense.isDeductible !== false)
    .reduce((total, expense) => total + getRecurringAnnualAmount(expense), 0);
  const fixedForecastAfterPayments = recurring.reduce(
    (total, expense) =>
      total +
      Math.max(
        0,
        getRecurringAnnualAmount(expense) -
          (matchedByRecurring.get(expense.id) ?? 0),
      ),
    0,
  );
  const fixedDeductibleForecastAfterPayments = recurring
    .filter((expense) => expense.isDeductible !== false)
    .reduce((total, expense) => {
      const matchedPayments = recurringPaymentMatches
        .filter((match) => match.recurringExpenseId === expense.id)
        .reduce((sum, match) => {
          const payment = yearExpenses.find(
            (candidate) => candidate.id === match.oneOffExpenseId,
          );
          return (
            sum + (payment?.isDeductible !== false ? (payment?.amount ?? 0) : 0)
          );
        }, 0);
      return (
        total + Math.max(0, getRecurringAnnualAmount(expense) - matchedPayments)
      );
    }, 0);
  const totalExpenses = oneOffExpenses + fixedForecastAfterPayments;
  const deductibleExpenses =
    oneOffDeductible + fixedDeductibleForecastAfterPayments;
  const nonDeductibleExpenses =
    oneOffNonDeductible +
    Math.max(0, fixedAnnualized - fixedDeductibleAnnualized);
  const expenseRatioPct =
    rentalIncome > 0 ? (totalExpenses / rentalIncome) * 100 : 0;

  const referenceDate = dayjs(`${year}-12-31`).isAfter(
    dayjs(params.asOf ?? new Date()),
    "day",
  )
    ? dayjs(params.asOf ?? new Date())
    : dayjs(`${year}-12-31`);
  const activeLeases = propertyLeases
    .filter((lease) => {
      const start = dayjs(lease.startDate);
      const end = lease.endDate ? dayjs(lease.endDate) : null;
      return (
        start.isValid() &&
        !referenceDate.isBefore(start, "day") &&
        (!end || !end.isValid() || referenceDate.isBefore(end, "day")) &&
        (property.rentalMode === "PER_ROOM"
          ? Boolean(lease.roomId)
          : !lease.roomId)
      );
    })
    .sort((a, b) => dayjs(b.startDate).diff(dayjs(a.startDate)));
  const currentLeases =
    property.rentalMode === "PER_ROOM"
      ? Array.from(
          activeLeases
            .reduce((byRoom, lease) => {
              if (!lease.roomId) return byRoom;
              const current = byRoom.get(lease.roomId);
              if (
                !current ||
                dayjs(lease.startDate).isAfter(dayjs(current.startDate))
              ) {
                byRoom.set(lease.roomId, lease);
              }
              return byRoom;
            }, new Map<string, Lease>())
            .values(),
        )
      : activeLeases.slice(0, 1);
  const monthlyRent = currentLeases.reduce(
    (total, lease) => total + getMonthlyRentForDate(lease, referenceDate),
    0,
  );
  const netProfit = rentalIncome - totalExpenses;

  return {
    property,
    year,
    rentalIncome,
    monthlyRent,
    oneOffExpenses,
    oneOffDeductible,
    oneOffNonDeductible,
    fixedAnnualized,
    fixedDeductibleAnnualized,
    fixedForecastAfterPayments,
    fixedDeductibleForecastAfterPayments,
    totalExpenses,
    deductibleExpenses,
    nonDeductibleExpenses,
    remainingMargin: netProfit,
    netProfit,
    expenseRatioPct,
  };
}

export function filterAnnualExpenseRecords(params: {
  oneOffExpenses: OneOffExpense[];
  recurringExpenses: RecurringExpense[];
  propertyId?: string;
  category?: string;
  type?: "all" | "oneOff" | "fixed";
}): { oneOffExpenses: OneOffExpense[]; recurringExpenses: RecurringExpense[] } {
  const { propertyId, category, type = "all" } = params;
  return {
    oneOffExpenses:
      type === "fixed"
        ? []
        : params.oneOffExpenses.filter(
            (expense) =>
              (!propertyId ||
                propertyId === "all" ||
                expense.propertyId === propertyId) &&
              (!category ||
                category === "all" ||
                expense.category === category),
          ),
    recurringExpenses:
      type === "oneOff"
        ? []
        : params.recurringExpenses.filter(
            (expense) =>
              (!propertyId ||
                propertyId === "all" ||
                expense.propertyId === propertyId) &&
              (!category || category === "all" || expense.type === category),
          ),
  };
}
