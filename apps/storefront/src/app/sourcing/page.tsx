"use client"
import { Dialog, DialogPanel, DialogTitle } from "@headlessui/react"
import React, { useState } from "react"
import { rank, valid, type Quote } from "./policy"
import "./fleet.css"
import {
  request,
  type PurchaseOrder,
  type AgentEvent,
  type Handoff,
} from "./desk"
import sample from "./catalog.json"
const strategies = [
  "Choose the lowest price",
  "Choose the fastest delivery",
  "Prefer the most reliable delivery record",
]
const defaults = [
  { name: "Berlin", stock: 32 },
  { name: "Hamburg", stock: 8 },
  { name: "Leipzig", stock: 90 },
  { name: "Dresden", stock: 48 },
  { name: "Cologne", stock: 64 },
  { name: "Bremen", stock: 22 },
  { name: "Munich", stock: 15 },
  { name: "Frankfurt", stock: 72 },
]
const eur = (n: number) =>
  (n / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" })
export default function Sourcing() {
  const [site, select] = useState(0),
    [days, deadline] = useState(5),
    [budget, limit] = useState(4800),
    [quotes, set] = useState<Quote[]>(sample),
    [approved, approve] = useState(false),
    [error, fail] = useState(false)
  const [review, show] = useState(false),
    [sort, order] = useState<"days" | "total">("total")
  const [depots, load] = useState(defaults)
  const stock = depots[site].stock,
    qty = Math.max(0, 150 - stock),
    location = depots[site].name
  const offers = rank(quotes, qty, days, Math.round(budget * 100))
  const eligible = offers.filter((q) => q.reason === "Eligible")
  const [brief, instruct] = useState(
    "Balance delivery speed, reliability and cost"
  )
  const [priority, setPriority] = useState("balanced")
  const [premium, allow] = useState(15)
  const [query, search] = useState("")
  const [filter, refine] = useState("Eligible")
  const [previous, remember] = useState<PurchaseOrder | null>(null)

  const [po, setOrder] = useState<PurchaseOrder | null>(null)
  const matches = (q: (typeof offers)[number], r: PurchaseOrder) =>
    q.supplier === r.supplier &&
    q.total === r.totalCents &&
    q.days === r.leadDays &&
    q.unit === r.unitCents &&
    q.shipping === r.shippingCents
  const winner = po ? eligible.find((q) => matches(q, po)) : eligible[0]
  const [busy, wait] = useState(false)
  const [failure, failRequest] = useState("")
  const [updates, receive] = useState<AgentEvent[]>([])
  const [selectedRole, highlight] = useState("")
  async function submit(accept: boolean) {
    if (!accept) {
      changeView("Team")
      receive([])
      highlight("")
      window.requestAnimationFrame(() =>
        document.querySelector(".switcher")?.scrollIntoView({ block: "start" })
      )
    }
    wait(true)
    failRequest("")
    try {
      const response = await request<PurchaseOrder>(
        accept ? "approve/" + po?.id : "review",
        accept
          ? {}
          : {
              warehouse: location,
              brief: brief.trim(),
              premium,
              priority,
              stock,
              days,
              budget: Math.round(budget * 100),
              quotes: quotes.map(
                ({ supplier, unit, shipping, days, capacity }) => ({
                  supplier,
                  unit,
                  shipping,
                  days,
                  capacity,
                })
              ),
            },
        accept ? undefined : (event) => receive((list) => [...list, event])
      )
      if (
        !eligible.some((q) => matches(q, response)) ||
        response.totalCents * 100 > eligible[0].total * (100 + premium) ||
        (accept && response.id !== po?.id) ||
        response.quantity !== qty
      )
        throw Error("Quote changed. Review the bids again.")
      search("")
      refine("Eligible")
      setOrder(response)
      if (!accept) {
        changeView("Team")
        highlight("")
      }
      show(true)
      approve(accept)
    } catch (err) {
      failRequest(
        err instanceof Error ? err.message : "Could not reach the server."
      )
    } finally {
      wait(false)
    }
  }
  const [elapsed, tick] = useState(0)
  React.useEffect(() => {
    tick(0)
    if (!busy) return
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [busy])
  const locked = approved || review || busy
  const scenarios = Array.from({ length: 10 }, (_, i) => ({
    limit: i + 1,
    bid: rank(quotes, qty, i + 1, Number.MAX_SAFE_INTEGER).find(
      (b) => b.reason === "Eligible"
    ),
  }))
  const sorted = offers
    .filter(
      (q) =>
        (filter === "All" || filter === q.reason) &&
        q.supplier.toLowerCase().includes(query.trim().toLowerCase())
    )
    .sort((a, b) => (a === winner ? -1 : b === winner ? 1 : a[sort] - b[sort]))
  const rating = (q: Quote) =>
    sample.find((x) => x.supplier === q.supplier)?.onTime
  const tag = review ? "✓ Recommended" : "Lowest cost"
  React.useEffect(() => {
    document.querySelector(".lanes")?.scrollTo(0, 0)
  }, [filter, query, sort, site, review, days, budget])
  const remaining = winner ? Math.round(budget * 100) - winner.total : 0

  const [peek, hover] = useState<number | null>(null)
  const [detail, inspect] = useState<(typeof offers)[number] | null>(null)

  const [view, changeView] = useState("Delivery")
  const ceiling = Math.round(budget * 100)
  const focus = locked ? days : (peek ?? days)
  const point = scenarios[focus - 1].bid
  const costs = scenarios.flatMap((x) => (x.bid ? [x.bid.total] : []))
  const bottom = Math.min(...costs, ceiling),
    top = Math.max(...costs, ceiling)
  const spread = Math.max(top - bottom, 100)
  const y = (n: number) => 142 - (100 * (n - bottom)) / spread
  const x = (d: number) => 32 + (d - 1) * 65
  function choose(n: number) {
    if (!locked) {
      deadline(n)
      hover(null)
      failRequest("")
    }
  }
  const messages: Handoff[] =
    po?.agent.steps ?? updates.flatMap((e) => (e.step ? [e.step] : []))
  const active = busy && !review ? updates[updates.length - 1]?.active : null
  const roles = [
    "Logistics",
    "Supplier risk",
    priority === "balanced" ? "Buyer" : "Priority rules",
  ]
  const change = () => {
    receive([])
    highlight("")
    changeView("Delivery")
    remember(approved ? null : po)
    show(false)
    setOrder(null)
    approve(false)
    failRequest("")
  }
  return (
    <div className="fleet">
      <header>
        <b>
          <svg width="32" height="27" viewBox="0 0 32 27" fill="currentColor">
            <path d="M0 26 12 1h7L7 26zm10 0L22 1h7L17 26zm10 0 6-12h6l-6 12z" />
          </svg>{" "}
          Fleet Sourcing
        </b>
        <span> /　 Purchase requests　 /　 BRK-42</span>
        <a href="https://github.com/vladislav77777/fleet-sourcing">GitHub ↗</a>
      </header>
      <main>
        <div className="heading">
          <h1>
            Brake kits <sup>BRK-42</sup>
          </h1>
          <div className="steps">
            {["Compare bids", "Review", "Ordered"].map((t, k) => (
              <span
                key={t}
                aria-current={
                  k === (approved ? 2 : review ? 1 : 0) ? "step" : undefined
                }
              >
                0{k + 1}　{t}
              </span>
            ))}
          </div>
        </div>
        <div className="overview">
          <div className="settings">
            <div className="part">
              <svg
                viewBox="-110 -110 220 220"
                role="img"
                aria-label="Brake rotor"
                stroke="currentColor"
                fill="none"
              >
                <path
                  d="M-108 0H108M0 -108V108"
                  strokeDasharray="12 3 2 3"
                  opacity=".55"
                />
                {[95, 92, 60, 56, 52, 47, 24, 21].map((r) => (
                  <circle
                    key={r}
                    r={r}
                    strokeWidth={r === 95 || r === 52 ? 2 : 1}
                  />
                ))}
                {Array.from({ length: 24 }, (_, i) => (
                  <g key={i} transform={"rotate(" + i * 15 + ")"}>
                    <circle cy="-85" r="2" />
                    <circle cx="4" cy="-77" r="2" />
                    <circle cx="9" cy="-68" r="2" />
                  </g>
                ))}
                {Array.from({ length: 5 }, (_, i) => (
                  <g key={i} transform={"rotate(" + i * 72 + ")"}>
                    <circle cy="-36" r="6" />
                    <circle cy="-36" r="8" />
                  </g>
                ))}
                <g transform="rotate(18)" stroke="#21221f" strokeWidth="2">
                  <path
                    fill="#ff592c"
                    d="M55 -49L72 -61L83 -57Q115 0 83 57L72 61L55 49L51 31L60 23V-23L51 -31Z"
                  />
                  <path d="M63 -43L74 -49Q98 0 74 49L63 43M70 -20V20M76 -20V20" />
                </g>
              </svg>
              <div>
                <small>Replenishment</small>
                <strong>
                  {qty} <em>kits</em>
                </strong>
                <span>{stock} on hand / 150 target</span>
              </div>
            </div>
            <fieldset disabled={locked}>
              <label>
                Warehouse
                <select value={site} onChange={(e) => select(+e.target.value)}>
                  {depots.map((x, i) => (
                    <option value={i} key={i}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Budget (EUR)
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={budget || ""}
                  onChange={(e) => limit(Math.max(0, +e.target.value))}
                />
              </label>
              <label>
                Delivery deadline
                <select
                  value={days}
                  onChange={(e) => deadline(+e.target.value)}
                >
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} {i ? "days" : "day"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="outline import">
                Import JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ""
                    if (!f) return
                    try {
                      if (f.size > 50000) throw Error()
                      const q = JSON.parse(await f.text())
                      if (
                        q?.sku === "BRK-42" &&
                        Array.isArray(q.depots) &&
                        q.depots.length &&
                        q.depots.every(
                          (d: { name: string; stock: number }) =>
                            typeof d.name === "string" &&
                            d.name.trim() &&
                            Number.isSafeInteger(d.stock) &&
                            d.stock >= 0
                        )
                      ) {
                        load(q.depots)
                        select(0)
                        fail(false)
                        return
                      }
                      if (
                        !Array.isArray(q) ||
                        !q.length ||
                        q.length > 50 ||
                        !q.every(valid)
                      )
                        throw Error()
                      refine("All")
                      search("")
                      set(
                        q.map((row: Quote) => ({
                          ...row,
                          supplier: row.supplier.trim(),
                        }))
                      )
                      fail(false)
                    } catch {
                      fail(true)
                    }
                  }}
                />
              </label>
              {error && (
                <p role="alert">
                  Invalid file. Check the JSON format in the README.
                </p>
              )}
              <button
                className="reset"
                onClick={() => {
                  failRequest("")
                  remember(null)
                  setPriority("balanced")
                  instruct("Balance delivery speed, reliability and cost")
                  allow(15)
                  search("")
                  refine("Eligible")
                  load(defaults)
                  set(sample)
                  fail(false)
                  select(0)
                  limit(4800)
                  deadline(5)
                }}
              >
                Reset
              </button>
            </fieldset>
          </div>
          <div className="compare">
            <div className="switcher">
              {["Delivery", "Price curve", "Quotes", "Team"].map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => {
                    hover(null)
                    changeView(v)
                  }}
                >
                  {v}
                </button>
              ))}
              {view !== "Team" && view !== "Price curve" && (
                <label>
                  Sort by{" "}
                  <select
                    value={sort}
                    onChange={(e) =>
                      order(e.target.value === "days" ? "days" : "total")
                    }
                  >
                    <option value="total">Total cost</option>
                    <option value="days">Lead time</option>
                  </select>
                </label>
              )}
            </div>
            {view !== "Team" && view !== "Price curve" && (
              <div className="searchline">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  placeholder="Find supplier"
                  aria-label="Find supplier"
                />
                <select
                  value={filter}
                  aria-label="Filter quotes"
                  onChange={(e) => refine(e.target.value)}
                >
                  {[
                    "All",
                    "Eligible",
                    "Too late",
                    "Low stock",
                    "Over budget",
                  ].map((k) => (
                    <option key={k} value={k}>
                      {k} (
                      {k === "All"
                        ? offers.length
                        : offers.filter((q) => q.reason === k).length}
                      )
                    </option>
                  ))}
                </select>
                <span>
                  {sorted.length} of {offers.length} quotes
                </span>
              </div>
            )}
            {view !== "Team" && view !== "Price curve" && !sorted.length && (
              <p>
                No quotes in this view.{" "}
                <button
                  onClick={() => {
                    search("")
                    refine("All")
                  }}
                >
                  Show all
                </button>
              </p>
            )}
            {view === "Team" ? (
              <div className="workshop">
                <div className="lead">
                  <h2>
                    {po?.agent.tool ??
                      (busy
                        ? "Review in progress"
                        : failure
                          ? "Review interrupted"
                          : "Sourcing team")}
                  </h2>
                  <small>
                    {po
                      ? po.agent.model + " · " + po.agent.seconds + "s"
                      : busy
                        ? "Live · " + elapsed + "s"
                        : eligible.length + " eligible"}
                  </small>
                </div>
                <p>
                  {brief} · Max +{premium}%
                </p>
                <div className="routing">
                  {roles.map((name, i) => {
                    const step = messages.find((item) => item.sender === name)
                    const skipped = po && name === "Buyer" && !step
                    return (
                      <button
                        key={name}
                        onClick={() =>
                          highlight(selectedRole === name ? "" : name)
                        }
                        aria-pressed={selectedRole === name}
                        className={step ? "sent" : active === name ? "now" : ""}
                      >
                        <small>
                          0{i + 1} {step ? "✓" : active === name ? "●" : ""}
                        </small>
                        <b>{name}</b>
                        <span>
                          {step?.tool ??
                            (skipped
                              ? "Single option"
                              : active === name
                                ? "Reviewing…"
                                : [
                                    "Delivery & stock",
                                    "Check alternatives",
                                    "Choose supplier",
                                  ][i])}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div aria-live="polite">
                  {messages.map((entry, i) =>
                    selectedRole &&
                    entry.sender !== selectedRole &&
                    entry.recipient !== selectedRole ? null : (
                      <div className="handoff" key={i}>
                        <div>
                          <b>
                            {entry.sender} → {entry.recipient}
                          </b>
                          <small>
                            {entry.kind === "rule"
                              ? "Rule"
                              : entry.seconds + "s"}
                          </small>
                        </div>
                        <span>
                          {entry.tool} · {entry.finding}
                        </span>
                      </div>
                    )
                  )}
                  {active && (
                    <p role="status">
                      {active} · {updates[updates.length - 1]?.task}
                    </p>
                  )}
                  {!messages.length && !busy && (
                    <p>
                      Run a review to see the proposals and the final handoff.
                    </p>
                  )}
                </div>
              </div>
            ) : view === "Delivery" ? (
              <div className="schedule">
                <div className="plan">
                  <h2>Delivery by day {days}</h2>
                  <span>Move the orange marker to change the deadline</span>
                </div>
                <div className="scale">
                  <div className="days">
                    {scenarios.map((x) => (
                      <span
                        key={x.limit}
                        className={x.limit === days ? "current" : ""}
                      >
                        {x.limit}
                      </span>
                    ))}
                    <input
                      type="range"
                      min="1"
                      max="10"
                      aria-label="Delivery days"
                      value={days}
                      disabled={locked}
                      onChange={(e) => choose(+e.target.value)}
                    />
                  </div>
                </div>
                <div className="lanes">
                  {sorted.map((q, j) => (
                    <div
                      key={j}
                      className={"lane " + (q === winner ? "best" : "")}
                    >
                      <button className="vendor" onClick={() => inspect(q)}>
                        {q.supplier} ↗
                        <small>
                          {q.capacity} kits{" "}
                          {rating(q) != null
                            ? " · " + rating(q) + "% on time"
                            : ""}
                        </small>
                      </button>
                      <div className="track">
                        <button
                          className="shipment"
                          aria-label={"Inspect " + q.supplier}
                          onClick={() => inspect(q)}
                          style={{
                            width:
                              Math.max(5, Math.min(95, q.days * 10 - 5)) + "%",
                          }}
                        >
                          <span>{q.days}d</span>
                        </button>
                        <i style={{ left: days * 10 - 5 + "%" }} />
                      </div>
                      <button className="price" onClick={() => inspect(q)}>
                        {eur(q.total)}
                        <small>
                          {q === winner
                            ? tag
                            : q.reason === "Too late"
                              ? q.days - days + " d late"
                              : q.reason}
                        </small>
                      </button>
                    </div>
                  ))}
                </div>
                {!offers.length && (
                  <p>
                    {qty ? "Enter a positive budget." : "Stock target met."}
                  </p>
                )}
                <div className="alternatives">
                  {scenarios.map(({ bid, limit: d }, k) =>
                    bid &&
                    bid.total <= ceiling &&
                    bid.total !== scenarios[k - 1]?.bid?.total ? (
                      <button
                        key={d}
                        disabled={locked}
                        aria-pressed={winner?.total === bid.total}
                        onClick={() => choose(d)}
                      >
                        {d} {d === 1 ? "day" : "days"} · {eur(bid.total)}
                      </button>
                    ) : null
                  )}
                </div>
              </div>
            ) : view === "Price curve" ? (
              <section>
                <div className="caption">
                  <b>Lowest delivered cost</b>
                  <span>
                    {point
                      ? point.supplier +
                        " · " +
                        eur(point.total) +
                        (point.total > ceiling ? " (over budget)" : "")
                      : "No bids"}{" "}
                    / Day {focus}
                  </span>
                </div>
                <svg className="curve" viewBox="0 0 650 194" aria-hidden="true">
                  {scenarios.map(({ limit: d, bid }, j) => {
                    const prev = scenarios[j - 1]?.bid
                    return (
                      <g key={d}>
                        <path
                          stroke="#deded9"
                          strokeDasharray="2 3"
                          d={"M" + x(d) + " 22V158"}
                        />
                        {bid && (
                          <>
                            <path
                              d={
                                "M" +
                                (x(d) - 32) +
                                " " +
                                y(prev?.total ?? bid.total) +
                                "V" +
                                y(bid.total) +
                                "h65"
                              }
                              fill="none"
                              stroke="#262724"
                              strokeWidth="2.5"
                            />
                            {prev?.total !== bid.total &&
                              quotes.length <= 3 && (
                                <text
                                  className="cost"
                                  textAnchor={d > 8 ? "end" : "start"}
                                  x={x(d)}
                                  y={y(bid.total) - 13}
                                  fontSize="13"
                                  fontWeight="600"
                                >
                                  {eur(bid.total)}
                                </text>
                              )}
                          </>
                        )}
                        <text
                          x={x(d)}
                          y="183"
                          textAnchor="middle"
                          fontSize="14"
                          fontWeight={d === focus ? 800 : 400}
                        >
                          {d}
                        </text>
                      </g>
                    )
                  })}
                  <path
                    stroke="#d24419"
                    strokeDasharray="6 4"
                    d={"M0 " + y(ceiling) + "h650"}
                  />
                  <path
                    stroke="#ed4a14"
                    strokeWidth="2"
                    d={"M" + x(focus) + " 6V160"}
                  />
                  <circle
                    cx={x(focus)}
                    cy={point ? y(point.total) : 158}
                    r="7"
                    stroke="white"
                    strokeWidth="2"
                    fill="#fa4c15"
                  />
                </svg>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={days}
                  disabled={locked}
                  aria-label="Delivery days"
                  onChange={(e) => choose(+e.target.value)}
                  onPointerMove={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    hover(
                      Math.min(
                        10,
                        Math.max(
                          1,
                          1 + Math.floor(((e.clientX - r.left) * 10) / r.width)
                        )
                      )
                    )
                  }}
                  onPointerLeave={() => hover(null)}
                  onBlur={() => hover(null)}
                />
                <div className="key">
                  <span>Drag to change delivery days</span>
                  <span>┄ Budget {eur(ceiling)}</span>
                </div>
              </section>
            ) : (
              <div className="scroller">
                <table>
                  <thead>
                    <tr>
                      <th>Supplier</th>
                      <th>Stock</th>
                      <th>Unit price</th>
                      <th>Freight</th>
                      <th>Lead time</th>
                      <th>Delivered</th>
                      <th>Decision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((q, j) => (
                      <tr
                        key={j}
                        className={winner === q ? "chosen" : ""}
                        onClick={() => inspect(q)}
                      >
                        <th>
                          <button>{q.supplier} ↗</button>
                        </th>
                        <td>{q.capacity}</td>
                        <td>{eur(q.unit)}</td>
                        <td>{eur(q.shipping)}</td>
                        <td>
                          <span
                            className="ticks"
                            style={{ width: Math.min(q.days, 10) * 6 }}
                          />
                          {q.days} d
                        </td>
                        <td>
                          <b>{eur(q.total)}</b>
                        </td>
                        <td>
                          {q === winner
                            ? tag
                            : q.reason === "Too late"
                              ? q.days - days + " d late"
                              : q.reason === "Over budget"
                                ? eur(q.total - ceiling) + " over"
                                : q.reason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        {!review && !busy && (
          <fieldset className="brief" disabled={locked}>
            <label>
              Buyer instructions
              <input
                type="text"
                maxLength={160}
                value={brief}
                onChange={(e) => {
                  setPriority("balanced")
                  instruct(e.target.value)
                }}
              />
            </label>
            <label>
              Max extra cost
              <select value={premium} onChange={(e) => allow(+e.target.value)}>
                {[0, 5, 10, 15, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}%
                  </option>
                ))}
              </select>
            </label>
            <div>
              {["Lowest cost", "Fastest", "Most reliable", "Agent choice"].map(
                (k, i) => (
                  <button
                    key={k}
                    aria-pressed={
                      priority === ["cost", "speed", "history", "balanced"][i]
                    }
                    onClick={() => {
                      setPriority(["cost", "speed", "history", "balanced"][i])
                      instruct(
                        strategies[i] ??
                          "Balance delivery speed, reliability and cost"
                      )
                    }}
                  >
                    {k}
                  </button>
                )
              )}
            </div>
            <span>
              Review covers all {eligible.length} eligible quotes. The limit
              applies above the cheapest eligible bid, within budget.
            </span>
          </fieldset>
        )}
        {review && po && (
          <article className="report">
            <small>
              {po.agent.model} · {po.agent.seconds}s　 /　 PO-
              {po.id.slice(0, 8)}
            </small>
            <h2>{po.agent.tool}</h2>
            <p>{po.agent.finding}</p>
            {po.agent.advice}
            <p>
              {po.agent.brief} · {po.agent.withinLimit} within the{" "}
              {po.agent.premium}% limit
            </p>
            {view !== "Team" && (
              <button onClick={() => changeView("Team")}>
                View team decisions ↗
              </button>
            )}
          </article>
        )}
        {previous && (
          <p>
            Previous review · {previous.supplier} · {eur(previous.totalCents)} ·{" "}
            {previous.quantity} kits to {previous.warehouse}
          </p>
        )}
        {failure && <p role="alert">{failure}</p>}
        <footer>
          <div>
            {winner ? (
              <>
                <b>
                  {review
                    ? approved
                      ? "Order · "
                      : "Recommendation · "
                    : "Baseline · "}
                  {winner.supplier}　 {eur(winner.total)}
                </b>
                <span>
                  {eur(remaining)} under budget · {winner.days} days to{" "}
                  {location}
                </span>
              </>
            ) : (
              <b>
                {qty
                  ? "No eligible supplier. Check budget, deadline and stock."
                  : "Stock target met."}
              </b>
            )}
          </div>
          {review && (
            <button disabled={busy} onClick={change}>
              {approved ? "New request" : "Edit request"}
            </button>
          )}
          {approved ? (
            <a
              className="primary"
              download="BRK-42.json"
              href={
                "data:application/json;charset=utf-8," +
                encodeURIComponent(JSON.stringify(po, null, 2))
              }
            >
              Download PO
            </a>
          ) : (
            <button
              className="primary"
              disabled={!winner || busy || !brief.trim()}
              onClick={() => submit(review)}
            >
              {busy
                ? (review ? "Approving" : "Reviewing bids") +
                  " · " +
                  elapsed +
                  "s"
                : review
                  ? "Approve order"
                  : "Run review"}
            </button>
          )}
        </footer>
        <small>Sandbox · Orders stay in this demo.</small>
      </main>
      <Dialog
        className="fleet-modal"
        open={!!detail}
        onClose={() => inspect(null)}
      >
        <DialogPanel transition className="sheet">
          <button
            className="x"
            onClick={() => inspect(null)}
            aria-label="Close"
          >
            ×
          </button>
          <DialogTitle>{detail?.supplier}</DialogTitle>
          {detail && (
            <>
              <p>
                {detail.reason} · {location} warehouse
              </p>
              <dl>
                <dt>On-time history</dt>
                <dd>
                  {rating(detail) != null
                    ? rating(detail) + "% (sample)"
                    : "Unavailable"}
                </dd>
                <dt>Quantity requested</dt>
                <dd>{qty} kits</dd>
                <dt>Available</dt>
                <dd>{detail.capacity} kits</dd>
                <dt>Lead time</dt>
                <dd>{detail.days} days</dd>
                <dt>
                  {qty} × {eur(detail.unit)}
                </dt>
                <dd>{eur(qty * detail.unit)}</dd>
                <dt>Freight</dt>
                <dd>{eur(detail.shipping)}</dd>
                <dt>Delivered cost</dt>
                <dd>{eur(detail.total)}</dd>
              </dl>
              <p>
                {detail.capacity < qty
                  ? qty - detail.capacity + " kits short."
                  : detail.days > days
                    ? "Arrives " +
                      (detail.days - days) +
                      " days after the deadline."
                    : detail.total > ceiling
                      ? eur(detail.total - ceiling) + " over budget."
                      : winner && detail.total > eligible[0].total
                        ? eur(detail.total - eligible[0].total) +
                          " more than the lowest eligible bid."
                        : "Meets the deadline and budget."}
              </p>
              {!locked &&
                detail.days > 0 &&
                detail.days <= 10 &&
                detail.days !== days &&
                detail.capacity >= qty && (
                  <button
                    className="primary"
                    onClick={() => {
                      choose(detail.days)
                      inspect(null)
                    }}
                  >
                    Compare with a {detail.days}-day deadline
                  </button>
                )}
            </>
          )}
        </DialogPanel>
      </Dialog>
    </div>
  )
}
