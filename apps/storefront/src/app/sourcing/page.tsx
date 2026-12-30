"use client"
import React, { useState } from "react"
import { rank, valid, type Quote } from "./policy"
import "./fleet.css"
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
  const [depots, load] = useState(defaults)
  const stock = depots[site].stock,
    qty = Math.max(0, 150 - stock),
    location = depots[site].name
  const offers = rank(quotes, qty, days, Math.round(budget * 100))
  const winner = offers.find((q) => q.reason === "Eligible")
  const po = winner && {
    warehouse: location,
    sku: "BRK-42",
    quantity: qty,
    supplier: winner.supplier,
    unitCents: winner.unit,
    shippingCents: winner.shipping,
    totalCents: winner.total,
    currency: "EUR",
    leadDays: winner.days,
    maxDays: days,
    budgetCents: Math.round(budget * 100),
    status: "approved simulation",
  }
  return (
    <div className="ops">
      <header>
        <b>
          <i />
          Fleet Sourcing
        </b>
        <span>Procurement</span>
        <a href="https://github.com/vladislav77777/fleet-sourcing">GitHub ↗</a>
      </header>
      <main>
        <small>02 / FLEET OPERATIONS　 ·　 SIMULATION</small>
        <h1>Replenish brake kits</h1>
        <p>
          Bring one depot back to 150 kits. Compare delivered cost against the
          maintenance deadline.
        </p>
        <div className="grid">
          <aside>
            <small>ORDER RULES　/　BRK-42</small>
            <fieldset disabled={approved}>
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
                Budget in EUR
                <input
                  type="number"
                  min="1"
                  value={budget || ""}
                  onChange={(e) => limit(+e.target.value)}
                />
              </label>
              <label>
                Delivery within <em>{days} days</em>
                <input
                  type="range"
                  min="1"
                  max="10"
                  value={days}
                  onChange={(e) => deadline(+e.target.value)}
                />
              </label>
              <label>
                Quotes or stock · JSON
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
                  Invalid file. Check the quote format in the README.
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
                Restore example
              </button>
            </fieldset>
          </aside>
          <section>
            <article>
              <small>
                {location.toUpperCase()}　/　{stock} IN STOCK
              </small>
              <h2>
                {qty} kits needed{" "}
                <mark>
                  {offers.filter((q) => q.reason === "Eligible").length}{" "}
                  eligible
                </mark>
              </h2>
              {offers.map((q, i) => (
                <div
                  key={i}
                  className={"offer " + (q === winner ? "active" : "")}
                >
                  <div>
                    <strong>{q.supplier}</strong>
                    {eur(q.unit)} each + {eur(q.shipping)} freight
                  </div>
                  <div>
                    <strong>{q.days} days</strong>
                    {q.capacity} available
                  </div>
                  <div>
                    <strong>{eur(q.total)}</strong>
                    {q === winner ? "Best eligible" : q.reason}
                  </div>
                  <div
                    className="bar"
                    style={{
                      width:
                        (100 * q.total) / offers[offers.length - 1].total + "%",
                    }}
                  />
                </div>
              ))}
            </article>
            <article aria-live="polite">
              <small>
                {approved
                  ? "APPROVED LOCALLY"
                  : winner
                    ? "PURCHASE ORDER　/　DRAFT"
                    : "ORDER BLOCKED"}
              </small>
              {winner ? (
                <>
                  <h2>
                    {winner.supplier} · {eur(winner.total)}
                  </h2>
                  <p>
                    {eur(Math.round(budget * 100) - winner.total)} left in
                    budget. Lowest delivered price within {days} days.
                  </p>
                  {approved ? (
                    <>
                      <a
                        className="button"
                        download="BRK-42.json"
                        href={
                          "data:application/json;charset=utf-8," +
                          encodeURIComponent(JSON.stringify(po, null, 2))
                        }
                      >
                        Download PO ↓
                      </a>
                      <button className="quiet" onClick={() => approve(false)}>
                        Start over
                      </button>
                    </>
                  ) : (
                    <button disabled={error} onClick={() => approve(true)}>
                      Approve demo order →
                    </button>
                  )}
                </>
              ) : (
                <p>
                  {qty
                    ? "No eligible offer. Check budget, stock and deadline."
                    : "Stock target already met."}
                </p>
              )}
            </article>
          </section>
        </div>
        <footer>
          Vladislav Grigorev　 /　 Local simulation · No orders sent
        </footer>
      </main>
    </div>
  )
}
