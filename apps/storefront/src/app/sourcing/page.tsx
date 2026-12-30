"use client"
import React, { useState } from "react"
import { rank, valid, type Quote } from "./policy"
import "./fleet.css"
import { request, type PurchaseOrder } from "./desk"
const defaults = [
  { name: "Berlin", stock: 32 },
  { name: "Hamburg", stock: 8 },
  { name: "Leipzig", stock: 90 },
]
const sample = [
  {
    supplier: "Rhein Parts",
    unit: 3150,
    shipping: 12000,
    days: 8,
    capacity: 250,
  },
  {
    supplier: "Axle Works",
    unit: 3520,
    shipping: 6500,
    days: 4,
    capacity: 140,
  },
  { supplier: "Orbit Supply", unit: 3990, shipping: 0, days: 2, capacity: 300 },
]
const eur = (n: number) =>
  (n / 100).toLocaleString("en-IE", { style: "currency", currency: "EUR" })
export default function Sourcing() {
  const [site, select] = useState(0),
    [days, deadline] = useState(5),
    [budget, limit] = useState(4800),
    [quotes, set] = useState(sample),
    [approved, approve] = useState(false),
    [error, fail] = useState(false)
  const [review, show] = useState(false),
    [sort, order] = useState<"days" | "total">("total")
  const [depots, load] = useState(defaults)
  const stock = depots[site].stock,
    qty = Math.max(0, 150 - stock),
    location = depots[site].name
  const offers = rank(quotes, qty, days, Math.round(budget * 100))
  const winner = offers.find((q) => q.reason === "Eligible")

  const [po, setOrder] = useState<PurchaseOrder | null>(null)
  const [busy, wait] = useState(false)
  const [failure, failRequest] = useState("")
  async function submit(accept: boolean) {
    wait(true)
    failRequest("")
    try {
      const response = await request<PurchaseOrder>(
        accept ? "approve/" + po?.id : "review",
        accept
          ? {}
          : {
              warehouse: location,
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
            }
      )
      if (
        !winner ||
        response.totalCents !== winner.total ||
        response.supplier !== winner.supplier ||
        response.quantity !== qty
      )
        throw Error("Quote changed. Review the bids again.")
      setOrder(response)
      if (!accept)
        window.requestAnimationFrame(() =>
          document
            .querySelector(".report")
            ?.scrollIntoView({ block: "nearest" })
        )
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
  const locked = approved || review || busy
  const scenarios = Array.from({ length: 10 }, (_, i) => ({
    limit: i + 1,
    bid: rank(quotes, qty, i + 1, Math.round(budget * 100)).find(
      (b) => b.reason === "Eligible"
    ),
  })).filter((v, i, all) => v.bid && v.bid.total !== all[i - 1]?.bid?.total)
  const sorted = [...offers].sort((a, b) => a[sort] - b[sort])
  const horizon = Math.max(days, ...offers.map((q) => q.days), 10)
  const remaining = winner ? Math.round(budget * 100) - winner.total : 0
  return (
    <div className="fleet">
      <header>
        <b>
          <svg width="28" height="28" viewBox="0 0 28 28" fill="#abe1b0">
            <path d="M1 22 11 4h6L7 22zm9 0L20 4h6L16 22zm9 0 5-9 4 9z" />
          </svg>
          Fleet Sourcing
        </b>
        <span>Purchasing　 /　 Requests for quotation</span>
        <a href="https://github.com/vladislav77777/fleet-sourcing">
          Source code ↗
        </a>
        <small>Sandbox</small>
      </header>
      <main>
        <div className="title">
          <div>
            <div className="ref">Fleet maintenance　 /　 RFQ-2048</div>
            <h1>Brake kits / BRK-42</h1>
          </div>
          <div className="orderref">
            {approved
              ? "Approved"
              : review
                ? "Awaiting approval"
                : busy
                  ? "Evaluating quotes"
                  : "Bid comparison"}
            {po && review && <code>　PO-{po.id.slice(0, 8)}</code>}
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
              onChange={(e) => limit(+e.target.value)}
            />
          </label>
          <label>
            Delivery deadline
            <select value={days} onChange={(e) => deadline(+e.target.value)}>
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1} {i ? "days" : "day"}
                </option>
              ))}
            </select>
          </label>
          <label className="button">
            ↑　Import JSON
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
                  set(q)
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
            className="quiet"
            onClick={() => {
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
        <div className="workspace">
          <section>
            {review && po && (
              <article className="report">
                <div className="row">
                  <h2>{po.agent.tool}</h2>
                  <small>
                    {po.agent.model} · {po.agent.seconds}s
                  </small>
                </div>
                <div className="caption">
                  <b>{po.agent.finding}</b>
                  <p>Suggested check · {po.agent.advice}</p>
                </div>
              </article>
            )}
            <article>
              <div className="row">
                <h2>
                  Supplier bids <small>{offers.length}</small>
                </h2>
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
              </div>
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Supplier",
                        "Available",
                        "Unit price",
                        "Freight",
                        "Delivery",
                        "Total",
                        "Decision",
                      ].map((x) => (
                        <th key={x}>{x}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((q, i) => (
                      <tr key={i} className={winner === q ? "selected" : ""}>
                        <td data-label="Supplier">
                          <b>{q.supplier}</b>
                        </td>
                        <td data-label="Available">{q.capacity}</td>
                        <td data-label="Unit price">{eur(q.unit)}</td>
                        <td data-label="Freight">{eur(q.shipping)}</td>
                        <td data-label="Delivery">{q.days} d</td>
                        <td data-label="Total">
                          <b>{eur(q.total)}</b>
                          {winner && q !== winner && (
                            <small>
                              {q.total > winner.total ? "+" : ""}
                              {eur(q.total - winner.total)} vs best
                            </small>
                          )}
                        </td>
                        <td data-label="Decision">
                          <span
                            className={
                              winner === q
                                ? "best"
                                : q.reason === "Eligible"
                                  ? "ok"
                                  : "bad"
                            }
                          >
                            {winner === q ? "Best bid" : q.reason}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!offers.length && (
                <p className="empty">
                  {qty ? "Enter a valid budget." : "Stock target already met."}
                </p>
              )}
              <div className="caption">
                Prices include freight for {qty} kits. Only bids that cover the
                entire order qualify.
              </div>
            </article>
            {!locked && scenarios.length > 0 && (
              <article className="scenarios">
                <div className="row">
                  <h2>Cost by deadline</h2>
                  <span>Choose a delivery window</span>
                </div>
                {scenarios.map(
                  ({ limit, bid }) =>
                    bid && (
                      <button
                        key={limit}
                        aria-pressed={limit === days}
                        onClick={() => deadline(limit)}
                      >
                        <b>
                          {limit} {limit === 1 ? "day" : "days"}
                        </b>
                        <span>{bid.supplier}</span>
                        <b>{eur(bid.total)}</b>
                        <span>
                          {!winner
                            ? "Within budget"
                            : bid.total === winner.total
                              ? "Current cost"
                              : (bid.total < winner.total ? "Save " : "Add ") +
                                eur(Math.abs(winner.total - bid.total))}
                        </span>
                      </button>
                    )
                )}
              </article>
            )}
            {offers.length > 0 && (
              <article>
                <div className="row">
                  <h2>Delivery schedule</h2>
                  <span className="legend">Deadline · day {days}</span>
                </div>
                <div className="chart">
                  {sorted.map((q, i) => (
                    <div key={i} className="lane">
                      <b>{q.supplier}</b>
                      <div className="track">
                        <i
                          style={{
                            width: (100 * q.days) / horizon + "%",
                            background:
                              q.days > days
                                ? "#cc793a"
                                : winner === q
                                  ? "#12745a"
                                  : "#91bda9",
                          }}
                        />
                        <em style={{ left: (100 * days) / horizon + "%" }} />
                      </div>
                      <span>{q.days} d</span>
                    </div>
                  ))}
                </div>
                {winner &&
                  offers[0].reason === "Too late" &&
                  offers[0].total < winner.total && (
                    <div className="caption">
                      {offers[0].supplier} costs{" "}
                      {eur(winner.total - offers[0].total)} less but misses the
                      deadline by {offers[0].days - days} d.
                    </div>
                  )}
              </article>
            )}
          </section>
          <aside aria-live="polite">
            <div className="row">
              <h2>
                {approved
                  ? "Purchase order"
                  : review
                    ? "Review order"
                    : "Order summary"}
              </h2>
              <small>
                {approved
                  ? "Approved"
                  : review
                    ? "Review"
                    : winner
                      ? "Draft"
                      : "Blocked"}
              </small>
            </div>
            <div className="summary">
              <b>Brake kit · BRK-42</b>
              <p>{location} warehouse</p>
              <dl>
                <dt>Stock on hand</dt>
                <dd>{stock} / 150</dd>
                <dt>Order quantity</dt>
                <dd>{qty} kits</dd>
              </dl>
              {winner ? (
                <>
                  <hr />
                  <p>Selected supplier</p>
                  <h2>{winner.supplier}</h2>
                  <dl>
                    <dt>
                      {qty} × {eur(winner.unit)}
                    </dt>
                    <dd>{eur(qty * winner.unit)}</dd>
                    <dt>Freight</dt>
                    <dd>{eur(winner.shipping)}</dd>
                    <dt>Arrival</dt>
                    <dd>Day {winner.days}</dd>
                  </dl>
                  <hr />
                  <div className="total">
                    Total <b>{eur(winner.total)}</b>
                  </div>
                  <meter
                    min={0}
                    max={Math.round(budget * 100)}
                    value={winner.total}
                    aria-label="Budget used"
                  />
                  <p>
                    {eur(remaining)} remaining of{" "}
                    {eur(Math.round(budget * 100))}
                  </p>
                  {failure && <p role="alert">{failure}</p>}
                  {busy ? (
                    <p role="status">
                      {review
                        ? "Recording approval…"
                        : "Checking prices and running Qwen. Allow up to a minute…"}
                    </p>
                  ) : approved ? (
                    <>
                      <a
                        className="primary button"
                        download="BRK-42.json"
                        href={
                          "data:application/json;charset=utf-8," +
                          encodeURIComponent(JSON.stringify(po, null, 2))
                        }
                      >
                        Download PO ↓
                      </a>
                      <button
                        onClick={() => {
                          approve(false)
                          setOrder(null)
                          show(false)
                        }}
                      >
                        Start over
                      </button>
                    </>
                  ) : review ? (
                    <>
                      <button className="primary" onClick={() => submit(true)}>
                        Approve order
                      </button>
                      <button
                        onClick={() => {
                          show(false)
                          setOrder(null)
                          failRequest("")
                        }}
                      >
                        Edit request
                      </button>
                    </>
                  ) : (
                    <button
                      className="primary"
                      disabled={error}
                      onClick={() => submit(false)}
                    >
                      Run agent & review
                    </button>
                  )}
                </>
              ) : (
                <>
                  <h2>Order blocked</h2>
                  <p>
                    {qty
                      ? "No eligible bid. Check availability, budget and deadline."
                      : "Stock target already met."}
                  </p>
                </>
              )}
              {!review && (
                <p className="notice">
                  Review sends these bids and depot details to the server. Use
                  sample data only.
                </p>
              )}
              <p className="notice">Sandbox · No order is sent.</p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  )
}
