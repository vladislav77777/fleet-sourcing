export type Quote = {
  supplier: string
  unit: number
  shipping: number
  days: number
  capacity: number
}
export function valid(q: Quote) {
  return (
    !!q &&
    typeof q.supplier === "string" &&
    q.supplier.trim().length > 0 &&
    q.supplier.length <= 60 &&
    [q.unit, q.shipping, q.days, q.capacity].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 10000000
    ) &&
    q.unit > 0
  )
}
export function rank(
  quotes: Quote[],
  qty: number,
  days: number,
  budget: number
) {
  if (
    !Number.isInteger(qty) ||
    qty < 1 ||
    qty > 10000 ||
    !Number.isInteger(days) ||
    days < 1 ||
    !Number.isSafeInteger(budget) ||
    budget < 1 ||
    !quotes.every(valid)
  )
    return []
  return quotes
    .map((q) => {
      const total = q.unit * qty + q.shipping
      const reason =
        q.capacity < qty
          ? "Low stock"
          : q.days > days
            ? "Too late"
            : total > budget
              ? "Over budget"
              : "Eligible"
      return { ...q, total, reason }
    })
    .sort((a, b) => a.total - b.total || a.days - b.days)
}
