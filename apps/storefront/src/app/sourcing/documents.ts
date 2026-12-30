import { valid, type Quote } from "./policy"
function row(cells: unknown[]): Quote {
  const [supplier, unit, shipping, days, capacity] = cells.map((s) =>
    String(s ?? "").trim()
  )
  const amount = (x: string) =>
    /^\d+([.,]\d{1,2})?$/.test(x)
      ? Math.round(Number(x.replace(",", ".")) * 100)
      : NaN
  const q = {
    supplier,
    unit: amount(unit),
    shipping: amount(shipping),
    days: Number(days),
    capacity: Number(capacity),
  }
  if (
    cells.length !== 5 ||
    !/^\d+$/.test(days) ||
    !/^\d+$/.test(capacity) ||
    !valid(q)
  )
    throw Error("Check price, freight, lead days and capacity on every row.")
  return q
}
export async function readOffers(file: File): Promise<Quote[]> {
  if (file.size > 2_000_000) throw Error("Files must be under 2 MB.")
  const name = file.name.toLowerCase()
  let rows: unknown[][]
  if (name.endsWith(".json")) {
    const quotes = JSON.parse(await file.text())
    if (!Array.isArray(quotes) || !quotes.every(valid))
      throw Error("Use a JSON array with prices in cents.")
    return quotes
  }
  if (name.endsWith(".xlsx")) {
    const { readSheet } = await import("read-excel-file/browser")
    rows = await readSheet(file)
  } else if (name.endsWith(".pdf")) {
    const pdf = await import("pdfjs-dist")
    pdf.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString()
    const loading = pdf.getDocument({data: await file.arrayBuffer()})
    const doc = await loading.promise
    rows = []
    try {
      if (doc.numPages > 8) throw Error("Use up to eight pages.")
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i)
        const text = await page.getTextContent()
        const lines = new Map<number, string[]>()
        for (const item of text.items)
          if ("str" in item && item.str.trim()) {
            const y = Math.round(item.transform[5])
            lines.set(y, [...(lines.get(y) || []), item.str.trim()])
          }
        for (const parts of lines.values()) {
          const line = parts.join(" ")
          if (line.includes("|")) rows.push(line.split("|"))
          else if (parts.length === 5) rows.push(parts)
          else if (/\d/.test(line) && !/^BRK-42( EUR)?$/i.test(line))
            throw Error("Unrecognized PDF row. Use the template.")
        }
      }
    } finally {
      await loading.destroy()
    }
  } else throw Error("Choose a PDF, XLSX or JSON file.")
  if (
    rows
      .shift()
      ?.map((x) => String(x).trim().toLowerCase())
      .join("|") !== "supplier|unit eur|freight eur|days|capacity"
  )
    throw Error("Expected Supplier | Unit EUR | Freight EUR | Days | Capacity")
  return rows.map(row)
}
