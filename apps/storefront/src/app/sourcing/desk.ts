export type Handoff = {
  sender: string
  recipient: string
  tool: string
  finding: string
  seconds: number | null
  kind: "agent" | "rule"
}
export type AgentEvent = { active?: string; task?: string; step?: Handoff }
export async function request<T>(
  path: string,
  body?: object,
  onEvent?: (event: AgentEvent) => void
): Promise<T> {
  const key = "fleet-session-v1"
  let token = localStorage.getItem(key)
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0")
    ).join("")
    localStorage.setItem(key, token)
  }
  const res = await fetch("https://ops.2-29-54-110.sslip.io/fleet/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: onEvent ? "text/event-stream" : "application/json",
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(130000),
    credentials: "omit",
    cache: "no-store",
  })
  if (!res.ok) {
    const info = await res.json().catch(() => ({}))
    throw Error(
      typeof info.detail === "string"
        ? info.detail
        : "Server check failed. Review the inputs or try again."
    )
  }
  if (
    onEvent &&
    res.body &&
    res.headers.get("content-type")?.includes("text/event-stream")
  ) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ""
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) throw Error("Review interrupted. Reload before retrying.")
        buffer += value
        const lines = buffer.split("\n")
        buffer = lines.pop() || ""
        for (const line of lines) {
          if (!line.startsWith("data: ")) continue
          const event = JSON.parse(line.slice(6))
          if (event.error) throw Error(event.error)
          if (event.result) return event.result
          onEvent(event)
        }
      }
    } finally {
      await reader.cancel()
    }
  }
  return res.json()
}
export type PurchaseOrder = {
  id: string
  supplier: string
  totalCents: number
  quantity: number
  leadDays: number
  unitCents: number
  shippingCents: number
  warehouse: string
  agent: {
    steps: Handoff[]
    brief: string
    premium: number
    withinLimit: number
    tool: string
    finding: string
    advice: string
    model: string
    seconds: number
    tokens: number
  }
}
