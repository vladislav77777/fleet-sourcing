import type { Quote } from "./policy"

export const roles = [
  "Inventory",
  "RFQ",
  "Supplier risk",
  "Optimization",
  "Budget",
  "Procurement lead",
]
export type Depot = { name: string; stock: number }
export type Plan = {
  lines: {
    supplier: string
    quantity: number
    unitCents: number
    shippingCents: number
    leadDays: number
    totalCents: number
  }[]
  selection: string
  totalCents: number
  leadDays: number
  baseline: number
  alternatives: Plan[]
}
export type Run = {
  id: string
  run: string
  order?: string
  status: string
  version: number
  active: string
  error: string
  steps: {
    sender: string
    tool: string
    finding: string
    seconds?: number
    model?: string
    attempt?: number
    time: string
  }[]
  proposal: Plan | null
  original: Plan | null
  excluded: string
  request: {
    quotes: Quote[]
    warehouse: string
    stock: number
    budget: number
    days: number
    premium: number
    priority: string
    brief: string
    drill: boolean
  }
}
export async function request<T>(path: string, body?: object): Promise<T> {
  const key = "fleet-session-v1"
  let token = localStorage.getItem(key)
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0")
    ).join("")
    localStorage.setItem(key, token)
  }
  const response = await fetch(
    "https://ops.2-29-54-110.sslip.io/fleet/" + path,
    {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
      credentials: "omit",
      cache: "no-store",
    }
  )
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}))
    throw Error(
      typeof detail.detail === "string"
        ? detail.detail
        : "Request unavailable. Check your quotes or reload."
    )
  }
  return response.json()
}
