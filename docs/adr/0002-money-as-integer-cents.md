# Money as integer cents

Data lives in PostgreSQL through Prisma 7, and every amount (prices, discounts, totals) is stored and computed as an integer number of cents, so totals never suffer floating-point rounding. Amounts are converted to dollars only for display and in forms.
