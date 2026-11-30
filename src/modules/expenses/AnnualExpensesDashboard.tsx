import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControl,
  Grid,
  InputLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from "chart.js";
import { Bar } from "react-chartjs-2";
import dayjs from "dayjs";
import { Money } from "@/components/Money";
import {
  Lease,
  OneOffExpense,
  Property,
  RecurringExpense,
  Room,
} from "@/modules/properties/types";
import {
  AnnualPropertySummary,
  filterAnnualExpenseRecords,
  findPossibleDuplicateExpenses,
  getAnnualPropertySummary,
  getRecurringAnnualAmount,
} from "./annualSummary";

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip, Legend);

const expenseCategories = [
  ["renovation", "Reforma"],
  ["repair", "Reparación"],
  ["maintenance", "Mantenimiento"],
  ["furniture", "Mobiliario"],
  ["appliance", "Electrodoméstico"],
  ["improvement", "Mejora"],
  ["legal", "Gastos legales"],
  ["agency", "Agencia"],
  ["other", "Otro"],
  ["community", "Comunidad"],
  ["ibi", "IBI"],
  ["insurance", "Seguro"],
  ["garbage", "Basura"],
  ["adminFee", "Gestión"],
] as const;

const columns: Array<{
  key: keyof AnnualPropertySummary | "address";
  label: string;
  numeric?: boolean;
}> = [
  { key: "address", label: "Vivienda" },
  { key: "monthlyRent", label: "Alquiler mensual", numeric: true },
  { key: "rentalIncome", label: "Ingresos anuales", numeric: true },
  { key: "oneOffExpenses", label: "Gastos puntuales", numeric: true },
  { key: "fixedAnnualized", label: "Gastos fijos", numeric: true },
  { key: "totalExpenses", label: "Total gastado", numeric: true },
  { key: "deductibleExpenses", label: "Deducible marcado", numeric: true },
  { key: "remainingMargin", label: "Margen restante", numeric: true },
  { key: "netProfit", label: "Beneficio neto", numeric: true },
];

function sumSummaries(
  summaries: AnnualPropertySummary[],
): AnnualPropertySummary[] {
  const grouped = new Map<string, AnnualPropertySummary>();
  for (const summary of summaries) {
    const current = grouped.get(summary.property.id);
    if (!current) {
      grouped.set(summary.property.id, { ...summary });
      continue;
    }
    current.rentalIncome += summary.rentalIncome;
    current.oneOffExpenses += summary.oneOffExpenses;
    current.oneOffDeductible += summary.oneOffDeductible;
    current.oneOffNonDeductible += summary.oneOffNonDeductible;
    current.fixedAnnualized += summary.fixedAnnualized;
    current.fixedDeductibleAnnualized += summary.fixedDeductibleAnnualized;
    current.fixedForecastAfterPayments += summary.fixedForecastAfterPayments;
    current.fixedDeductibleForecastAfterPayments +=
      summary.fixedDeductibleForecastAfterPayments;
    current.totalExpenses += summary.totalExpenses;
    current.deductibleExpenses += summary.deductibleExpenses;
    current.nonDeductibleExpenses += summary.nonDeductibleExpenses;
    current.remainingMargin += summary.remainingMargin;
    current.netProfit += summary.netProfit;
    current.expenseRatioPct =
      current.rentalIncome > 0
        ? (current.totalExpenses / current.rentalIncome) * 100
        : 0;
  }
  return Array.from(grouped.values());
}

function getSummaryValue(
  summary: AnnualPropertySummary,
  key: keyof AnnualPropertySummary | "address",
): string | number {
  return key === "address"
    ? summary.property.address
    : (summary[key] as number);
}

interface AnnualExpensesDashboardProps {
  properties: Property[];
  expenses: OneOffExpense[];
  recurringExpenses: RecurringExpense[];
  leases: Lease[];
  rooms: Room[];
  selectedYear: string;
  onYearChange: (year: string) => void;
  selectedPropertyId: string;
  onPropertyChange: (propertyId: string) => void;
  selectedCategory: string;
  onCategoryChange: (category: string) => void;
  selectedType: string;
  onTypeChange: (type: string) => void;
}

export function AnnualExpensesDashboard({
  properties,
  expenses,
  recurringExpenses,
  leases,
  rooms,
  selectedYear,
  onYearChange,
  selectedPropertyId,
  onPropertyChange,
  selectedCategory,
  onCategoryChange,
  selectedType,
  onTypeChange,
}: AnnualExpensesDashboardProps) {
  const currentYear = new Date().getFullYear();
  const [sortKey, setSortKey] = useState<
    keyof AnnualPropertySummary | "address"
  >("netProfit");
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc");
  const [simPropertyId, setSimPropertyId] = useState(properties[0]?.id || "");
  const [simAmount, setSimAmount] = useState(0);
  const [simDeductibleAmount, setSimDeductibleAmount] = useState(0);

  const years = useMemo(() => {
    const dates = [
      ...expenses.map((expense) => expense.date),
      ...leases.flatMap((lease) => [lease.startDate, lease.endDate]),
    ]
      .filter((date): date is string => Boolean(date) && dayjs(date).isValid())
      .map((date) => dayjs(date).year());
    const firstYear = Math.min(
      currentYear,
      ...(dates.length ? dates : [currentYear]),
    );
    const boundedFirstYear = Math.max(firstYear, currentYear - 50);
    return Array.from(
      { length: currentYear - boundedFirstYear + 1 },
      (_, index) => boundedFirstYear + index,
    ).reverse();
  }, [currentYear, expenses, leases]);

  const {
    oneOffExpenses: filteredExpenses,
    recurringExpenses: filteredRecurring,
  } = useMemo(
    () =>
      filterAnnualExpenseRecords({
        oneOffExpenses: expenses,
        recurringExpenses,
        propertyId: selectedPropertyId,
        category: selectedCategory,
        type: selectedType as "all" | "oneOff" | "fixed",
      }),
    [
      expenses,
      recurringExpenses,
      selectedPropertyId,
      selectedCategory,
      selectedType,
    ],
  );

  const summariesByYear = useMemo(() => {
    const result = new Map<number, AnnualPropertySummary[]>();
    for (const year of years) {
      result.set(
        year,
        properties
          .filter(
            (property) =>
              selectedPropertyId === "all" ||
              property.id === selectedPropertyId,
          )
          .map((property) =>
            getAnnualPropertySummary({
              property,
              leases,
              rooms: rooms.filter((room) => room.propertyId === property.id),
              oneOffExpenses: filteredExpenses,
              recurringExpenses: filteredRecurring,
              year,
            }),
          ),
      );
    }
    return result;
  }, [
    years,
    properties,
    selectedPropertyId,
    leases,
    rooms,
    filteredExpenses,
    filteredRecurring,
  ]);

  const selectedSummaries = useMemo(() => {
    if (selectedYear === "all") {
      return sumSummaries(Array.from(summariesByYear.values()).flat());
    }
    return summariesByYear.get(Number(selectedYear)) ?? [];
  }, [selectedYear, summariesByYear]);

  const totalOf = (key: keyof AnnualPropertySummary) =>
    selectedSummaries.reduce(
      (total, summary) => total + Number(summary[key] || 0),
      0,
    );
  const totalIncome = totalOf("rentalIncome");
  const oneOffTotal = totalOf("oneOffExpenses");
  const fixedTotal = totalOf("fixedAnnualized");
  const totalExpenses = totalOf("totalExpenses");
  const deductibleTotal = totalOf("deductibleExpenses");
  const nonDeductibleTotal = totalOf("nonDeductibleExpenses");
  const netProfit = totalOf("netProfit");
  const remainingMargin = totalOf("remainingMargin");
  const expenseRatio =
    totalIncome > 0 ? (totalExpenses / totalIncome) * 100 : 0;

  const chartYears = [...years].sort((a, b) => a - b);
  const incomeExpenseData = {
    labels: chartYears.map(String),
    datasets: [
      {
        label: "Ingresos por alquiler",
        data: chartYears.map((year) =>
          (summariesByYear.get(year) ?? []).reduce(
            (sum, summary) => sum + summary.rentalIncome,
            0,
          ),
        ),
        backgroundColor: "#23856D",
      },
      {
        label: "Gastos",
        data: chartYears.map((year) =>
          (summariesByYear.get(year) ?? []).reduce(
            (sum, summary) => sum + summary.totalExpenses,
            0,
          ),
        ),
        backgroundColor: "#D9674F",
      },
    ],
  };
  const propertyEvolutionData = {
    labels: chartYears.map(String),
    datasets: properties
      .filter(
        (property) =>
          selectedPropertyId === "all" || property.id === selectedPropertyId,
      )
      .map((property, index) => ({
        label: property.address,
        data: chartYears.map(
          (year) =>
            summariesByYear
              .get(year)
              ?.find((summary) => summary.property.id === property.id)
              ?.totalExpenses ?? 0,
        ),
        backgroundColor: ["#3079A7", "#D29D34", "#8069A6", "#5C9B55"][
          index % 4
        ],
      })),
  };
  const profitEvolutionData = {
    labels: chartYears.map(String),
    datasets: [
      {
        label: "Beneficio neto",
        data: chartYears.map((year) =>
          (summariesByYear.get(year) ?? []).reduce(
            (sum, summary) => sum + summary.netProfit,
            0,
          ),
        ),
        backgroundColor: "#3079A7",
      },
    ],
  };

  const categoryTotals = new Map<string, number>();
  for (const expense of filteredExpenses) {
    if (
      !expense.date ||
      (selectedYear !== "all" &&
        dayjs(expense.date).year() !== Number(selectedYear))
    ) {
      continue;
    }
    categoryTotals.set(
      expense.category,
      (categoryTotals.get(expense.category) ?? 0) + expense.amount,
    );
  }
  if (selectedYear === "all" || Number(selectedYear) === currentYear) {
    for (const expense of filteredRecurring) {
      categoryTotals.set(
        expense.type,
        (categoryTotals.get(expense.type) ?? 0) +
          getRecurringAnnualAmount(expense),
      );
    }
  }
  const categoryLabelsByKey = new Map<string, string>(expenseCategories);
  const categoryData = {
    labels: Array.from(categoryTotals.keys()).map(
      (category) => categoryLabelsByKey.get(category) ?? category,
    ),
    datasets: [
      {
        label: "Gasto registrado",
        data: Array.from(categoryTotals.values()),
        backgroundColor: "#D29D34",
      },
    ],
  };

  const comparisonYear =
    selectedYear === "all" ? currentYear : Number(selectedYear);
  const currentComparison = (summariesByYear.get(comparisonYear) ?? []).reduce(
    (sum, summary) => sum + summary.netProfit,
    0,
  );
  const previousComparison = (
    summariesByYear.get(comparisonYear - 1) ?? []
  ).reduce((sum, summary) => sum + summary.netProfit, 0);
  const profitDifference = currentComparison - previousComparison;
  const profitDifferencePct =
    previousComparison !== 0
      ? (profitDifference / Math.abs(previousComparison)) * 100
      : null;

  const duplicates = findPossibleDuplicateExpenses(filteredExpenses).filter(
    (duplicate) =>
      selectedYear === "all" ||
      dayjs(duplicate.date).year() === Number(selectedYear),
  );
  const undatedCount =
    expenses.filter(
      (expense) =>
        (!expense.date || !dayjs(expense.date).isValid()) &&
        (selectedPropertyId === "all" ||
          expense.propertyId === selectedPropertyId),
    ).length +
    recurringExpenses.filter(
      (expense) =>
        (!expense.nextDueDate || !dayjs(expense.nextDueDate).isValid()) &&
        (selectedPropertyId === "all" ||
          expense.propertyId === selectedPropertyId),
    ).length;

  const sortedSummaries = [...selectedSummaries].sort((left, right) => {
    const leftValue = getSummaryValue(left, sortKey);
    const rightValue = getSummaryValue(right, sortKey);
    const result =
      typeof leftValue === "string" && typeof rightValue === "string"
        ? leftValue.localeCompare(rightValue)
        : Number(leftValue) - Number(rightValue);
    return sortDirection === "asc" ? result : -result;
  });
  const highestSpend = selectedSummaries.reduce<AnnualPropertySummary | null>(
    (highest, summary) =>
      !highest || summary.totalExpenses > highest.totalExpenses
        ? summary
        : highest,
    null,
  );
  const lowestSpend = selectedSummaries.reduce<AnnualPropertySummary | null>(
    (lowest, summary) =>
      !lowest || summary.totalExpenses < lowest.totalExpenses
        ? summary
        : lowest,
    null,
  );

  const simSummary = selectedSummaries.find(
    (summary) => summary.property.id === simPropertyId,
  );
  const simulatedExpenses = (simSummary?.totalExpenses ?? 0) + simAmount;
  const simulatedMargin = (simSummary?.remainingMargin ?? 0) - simAmount;
  const simulatedProfit = (simSummary?.netProfit ?? 0) - simAmount;
  const safeProgress = (amount: number, income: number) =>
    Math.min(100, Math.max(0, income > 0 ? (amount / income) * 100 : 0));

  const barOptions = {
    responsive: true,
    maintainAspectRatio: false,
    onClick: (_event: unknown, elements: Array<{ index: number }>) => {
      if (elements[0]) onYearChange(String(chartYears[elements[0].index]));
    },
    plugins: { legend: { position: "bottom" as const } },
  };
  const propertyBarOptions = {
    ...barOptions,
    onClick: (_event: unknown, elements: Array<{ datasetIndex: number }>) => {
      if (!elements[0]) return;
      const property = properties.filter(
        (candidate) =>
          selectedPropertyId === "all" || candidate.id === selectedPropertyId,
      )[elements[0].datasetIndex];
      if (property) onPropertyChange(property.id);
    },
  };

  return (
    <Stack spacing={2.5} sx={{ mb: 3 }}>
      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h5" sx={{ mb: 2 }}>
          Resumen económico anual
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={6} md={3}>
            <FormControl fullWidth>
              <InputLabel>Año fiscal</InputLabel>
              <Select
                value={selectedYear}
                label="Año fiscal"
                onChange={(event) => onYearChange(event.target.value)}
              >
                <MenuItem value="all">Todos los años</MenuItem>
                {years.map((year) => (
                  <MenuItem key={year} value={String(year)}>
                    {year}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <FormControl fullWidth>
              <InputLabel>Vivienda</InputLabel>
              <Select
                value={selectedPropertyId}
                label="Vivienda"
                onChange={(event) => onPropertyChange(event.target.value)}
              >
                <MenuItem value="all">Todas las viviendas</MenuItem>
                {properties.map((property) => (
                  <MenuItem key={property.id} value={property.id}>
                    {property.address}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <FormControl fullWidth>
              <InputLabel>Categoría</InputLabel>
              <Select
                value={selectedCategory}
                label="Categoría"
                onChange={(event) => onCategoryChange(event.target.value)}
              >
                <MenuItem value="all">Todas las categorías</MenuItem>
                {expenseCategories.map(([value, label]) => (
                  <MenuItem key={value} value={value}>
                    {label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <FormControl fullWidth>
              <InputLabel>Tipo de gasto</InputLabel>
              <Select
                value={selectedType}
                label="Tipo de gasto"
                onChange={(event) => onTypeChange(event.target.value)}
              >
                <MenuItem value="all">Todos los tipos</MenuItem>
                <MenuItem value="oneOff">Puntuales registrados</MenuItem>
                <MenuItem value="fixed">Fijos previstos</MenuItem>
              </Select>
            </FormControl>
          </Grid>
        </Grid>
      </Paper>

      <Grid container spacing={1.5}>
        {[
          ["Ingresos por alquiler", totalIncome, "#E7F2EE"],
          ["Gastos puntuales", oneOffTotal, "#F8EAE5"],
          ["Gastos fijos anualizados", fixedTotal, "#F5F0E3"],
          ["Total gastado / previsto", totalExpenses, "#F1E9E4"],
          ["Marcado deducible", deductibleTotal, "#E8F0E8"],
          ["Marcado no deducible", nonDeductibleTotal, "#F3ECEB"],
          ["Ingresos menos gastos", netProfit, "#E8EFF4"],
          ["Margen económico", remainingMargin, "#EDF0E8"],
        ].map(([label, amount, color]) => (
          <Grid key={String(label)} item xs={6} sm={4} md={3}>
            <Card
              elevation={0}
              sx={{ height: "100%", bgcolor: color as string }}
            >
              <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
                <Typography variant="caption" color="text.secondary">
                  {label}
                </Typography>
                <Typography variant="h6" fontWeight={700}>
                  <Money amount={Number(amount)} />
                </Typography>
              </CardContent>
            </Card>
          </Grid>
        ))}
        <Grid item xs={6} sm={4} md={3}>
          <Card elevation={0} sx={{ height: "100%", bgcolor: "#E9EFF0" }}>
            <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
              <Typography variant="caption" color="text.secondary">
                Ingresos consumidos por gastos
              </Typography>
              <Typography variant="h6" fontWeight={700}>
                {expenseRatio.toFixed(1)}%
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={6} sm={4} md={3}>
          <Card elevation={0} sx={{ height: "100%", bgcolor: "#F1EDE5" }}>
            <CardContent sx={{ p: 2, "&:last-child": { pb: 2 } }}>
              <Typography variant="caption" color="text.secondary">
                Beneficio neto vs. año anterior
              </Typography>
              <Typography variant="h6" fontWeight={700}>
                {profitDifference >= 0 ? "+" : "−"}
                <Money amount={Math.abs(profitDifference)} />
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {profitDifferencePct === null
                  ? "Sin base comparable"
                  : `${profitDifferencePct >= 0 ? "+" : ""}${profitDifferencePct.toFixed(1)}%`}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      <Alert severity="info">
        El margen es una diferencia económica, no un límite fiscal. “Marcado
        deducible” refleja la etiqueta guardada en cada gasto y no valida por sí
        sola su tratamiento tributario. Los gastos fijos son previsiones
        anualizadas; los pagos coincidentes se descuentan de esa previsión.
        Importes sujetos a revisión.
      </Alert>

      {(duplicates.length > 0 || undatedCount > 0) && (
        <Alert severity="warning">
          <Typography fontWeight={700}>
            Revisar posibles inconsistencias
          </Typography>
          {duplicates.length > 0 && (
            <Typography variant="body2">
              {duplicates.length} posible(s) duplicado(s) por vivienda, fecha,
              importe y descripción. No se ha eliminado ningún registro.
            </Typography>
          )}
          {undatedCount > 0 && (
            <Typography variant="body2">
              {undatedCount} gasto(s) sin fecha válida; no se incluyen en el
              resumen anual.
            </Typography>
          )}
        </Alert>
      )}

      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" sx={{ mb: 2 }}>
          Comparativa por vivienda
        </Typography>
        {highestSpend && lowestSpend && (
          <Stack
            direction="row"
            spacing={1}
            flexWrap="wrap"
            sx={{ mb: 1.5, gap: 1 }}
          >
            <Chip
              color="error"
              variant="outlined"
              label={`Mayor gasto: ${highestSpend.property.address}`}
            />
            <Chip
              color="success"
              variant="outlined"
              label={`Menor gasto: ${lowestSpend.property.address}`}
            />
          </Stack>
        )}
        <TableContainer>
          <Table size="small" sx={{ minWidth: 1050 }}>
            <TableHead>
              <TableRow>
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    align={column.numeric ? "right" : "left"}
                    sortDirection={
                      sortKey === column.key ? sortDirection : false
                    }
                    onClick={() => {
                      if (sortKey === column.key) {
                        setSortDirection(
                          sortDirection === "asc" ? "desc" : "asc",
                        );
                      } else {
                        setSortKey(column.key);
                        setSortDirection("desc");
                      }
                    }}
                    sx={{
                      cursor: "pointer",
                      fontWeight: 700,
                      whiteSpace: "nowrap",
                    }}
                  >
                    {column.label}
                    {sortKey === column.key
                      ? sortDirection === "asc"
                        ? " ↑"
                        : " ↓"
                      : ""}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {sortedSummaries.map((summary) => (
                <TableRow
                  key={summary.property.id}
                  hover
                  onClick={() => onPropertyChange(summary.property.id)}
                  sx={{ cursor: "pointer" }}
                >
                  {columns.map((column) => (
                    <TableCell
                      key={column.key}
                      align={column.numeric ? "right" : "left"}
                      sx={{ whiteSpace: "nowrap" }}
                    >
                      {column.key === "address" ? (
                        summary.property.address
                      ) : (
                        <Money
                          amount={Number(getSummaryValue(summary, column.key))}
                        />
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              {!sortedSummaries.length && (
                <TableRow>
                  <TableCell colSpan={columns.length} align="center">
                    No hay viviendas para estos filtros.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        {selectedSummaries.map((summary) => (
          <Box key={summary.property.id} sx={{ mt: 2 }}>
            <Stack
              direction="row"
              justifyContent="space-between"
              flexWrap="wrap"
            >
              <Typography variant="subtitle2" fontWeight={700}>
                {summary.property.address}
              </Typography>
              <Typography variant="body2">
                Ingresos <Money amount={summary.rentalIncome} /> · gastos
                marcados deducibles{" "}
                <Money amount={summary.deductibleExpenses} /> · margen{" "}
                <Money amount={summary.remainingMargin} />
              </Typography>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={safeProgress(
                summary.deductibleExpenses,
                summary.rentalIncome,
              )}
              sx={{
                mt: 0.75,
                height: 8,
                borderRadius: 1,
                bgcolor: "action.hover",
              }}
            />
            <Typography variant="caption" color="text.secondary">
              {safeProgress(
                summary.deductibleExpenses,
                summary.rentalIncome,
              ).toFixed(1)}
              %
              {
                " de los ingresos cubierto por gastos etiquetados como deducibles; sin representar un límite fiscal."
              }
            </Typography>
          </Box>
        ))}
      </Paper>

      <Grid container spacing={2}>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, height: 350 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Ingresos y gastos por año
            </Typography>
            <Bar data={incomeExpenseData} options={barOptions} />
          </Paper>
        </Grid>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, height: 350 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Evolución de gastos por vivienda
            </Typography>
            <Bar data={propertyEvolutionData} options={propertyBarOptions} />
          </Paper>
        </Grid>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, height: 350 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Beneficio neto por año
            </Typography>
            <Bar data={profitEvolutionData} options={barOptions} />
          </Paper>
        </Grid>
        <Grid item xs={12} md={6}>
          <Paper sx={{ p: 2, height: 350 }}>
            <Typography variant="h6" sx={{ mb: 1 }}>
              Gastos registrados por categoría
            </Typography>
            {categoryData.labels.length ? (
              <Bar
                data={categoryData}
                options={{ ...barOptions, onClick: undefined }}
              />
            ) : (
              <Typography color="text.secondary">
                Sin gastos registrados para este filtro.
              </Typography>
            )}
          </Paper>
        </Grid>
      </Grid>

      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" sx={{ mb: 1 }}>
          Simulador de gastos
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Simulación temporal: no registra el gasto ni determina automáticamente
          su deducibilidad.
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <FormControl fullWidth>
              <InputLabel>Vivienda</InputLabel>
              <Select
                value={simPropertyId}
                label="Vivienda"
                onChange={(event) => setSimPropertyId(event.target.value)}
              >
                {properties.map((property) => (
                  <MenuItem key={property.id} value={property.id}>
                    {property.address}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              type="number"
              label="Importe del gasto (€)"
              value={simAmount || ""}
              inputProps={{ min: 0, step: 0.01 }}
              onChange={(event) => {
                const amount = Math.max(0, Number(event.target.value) || 0);
                setSimAmount(amount);
                setSimDeductibleAmount((current) => Math.min(current, amount));
              }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              fullWidth
              type="number"
              label="Importe deducible estimado este año (€)"
              value={simDeductibleAmount || ""}
              inputProps={{ min: 0, max: simAmount, step: 0.01 }}
              onChange={(event) =>
                setSimDeductibleAmount(
                  Math.min(
                    simAmount,
                    Math.max(0, Number(event.target.value) || 0),
                  ),
                )
              }
              helperText="Introduce manualmente la parte estimada; la normativa y el tipo de gasto pueden limitarla."
            />
          </Grid>
        </Grid>
        {simSummary && (
          <Grid container spacing={2} sx={{ mt: 0.5 }}>
            {[
              ["Total de gastos tras la simulación", simulatedExpenses],
              ["Margen económico restante", simulatedMargin],
              ["Beneficio neto estimado", simulatedProfit],
              ["Deducción estimada indicada", simDeductibleAmount],
            ].map(([label, amount]) => (
              <Grid item xs={6} md={3} key={String(label)}>
                <Typography variant="caption" color="text.secondary">
                  {label}
                </Typography>
                <Typography fontWeight={700}>
                  <Money amount={Number(amount)} />
                </Typography>
              </Grid>
            ))}
          </Grid>
        )}
        <Button
          sx={{ mt: 2 }}
          size="small"
          onClick={() => {
            setSimAmount(0);
            setSimDeductibleAmount(0);
          }}
        >
          Limpiar simulación
        </Button>
      </Paper>
    </Stack>
  );
}
