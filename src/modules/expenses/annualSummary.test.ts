import { describe, expect, it } from "vitest";
import {
  filterAnnualExpenseRecords,
  findPossibleDuplicateExpenses,
  getAnnualPropertySummary,
  getAnnualRentalIncome,
} from "./annualSummary";
import {
  Lease,
  OneOffExpense,
  Property,
  RecurringExpense,
} from "@/modules/properties/types";

const property: Property = {
  id: "property-1",
  organizationId: "org-1",
  address: "Islas Canarias",
  purchasePrice: 100000,
};

const leases: Lease[] = [
  {
    id: "lease-1",
    propertyId: property.id,
    startDate: "2025-01-01",
    endDate: "2025-03-31",
    monthlyRent: 1000,
    rentAdjustments: [{ effectiveDate: "2025-02-01", newMonthlyRent: 1100 }],
  },
  {
    id: "lease-2",
    propertyId: property.id,
    startDate: "2025-05-01",
    monthlyRent: 1200,
  },
];

const oneOffExpenses: OneOffExpense[] = [
  {
    id: "expense-1",
    propertyId: property.id,
    date: "2025-05-12",
    amount: 120,
    category: "other",
    description: "Seguro vivienda",
  },
  {
    id: "expense-2",
    propertyId: property.id,
    date: "2025-05-12",
    amount: 120,
    category: "other",
    description: "Seguro vivienda",
  },
];

const recurringExpenses: RecurringExpense[] = [
  {
    id: "recurring-1",
    propertyId: property.id,
    type: "insurance",
    amount: 120,
    periodicity: "yearly",
    nextDueDate: "2025-05-10",
  },
];

describe("annual expense summary calculations", () => {
  it("uses lease dates, rent adjustments, and vacancy periods for annual income", () => {
    const income = getAnnualRentalIncome({
      property,
      leases,
      year: 2025,
      asOf: "2025-12-31",
    });

    expect(income).toBeCloseTo(12800, 2);
  });

  it("does not project income after the requested as-of date", () => {
    const income = getAnnualRentalIncome({
      property,
      leases,
      year: 2025,
      asOf: "2025-01-31",
    });

    expect(income).toBeCloseTo(1000, 2);
  });

  it("detects exact duplicate records without deleting them", () => {
    expect(findPossibleDuplicateExpenses(oneOffExpenses)).toHaveLength(1);
  });

  it("filters records by property, category, and expense type", () => {
    const filtered = filterAnnualExpenseRecords({
      oneOffExpenses,
      recurringExpenses,
      propertyId: property.id,
      category: "insurance",
      type: "fixed",
    });

    expect(filtered.oneOffExpenses).toHaveLength(0);
    expect(filtered.recurringExpenses.map((expense) => expense.id)).toEqual([
      "recurring-1",
    ]);
  });

  it("subtracts a matching recorded payment from the fixed annual forecast", () => {
    const summary = getAnnualPropertySummary({
      property,
      leases,
      oneOffExpenses: [oneOffExpenses[0]],
      recurringExpenses,
      year: 2025,
      asOf: "2025-12-31",
    });

    expect(summary.fixedAnnualized).toBe(120);
    expect(summary.fixedForecastAfterPayments).toBe(0);
    expect(summary.totalExpenses).toBe(120);
    expect(summary.deductibleExpenses).toBe(120);
    expect(summary.netProfit).toBeCloseTo(12680, 2);
  });
});
