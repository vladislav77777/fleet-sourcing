"use client"
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Tab,
  TabList,
  TabPanels,
  TabPanel,
  TabGroup,
} from "@headlessui/react"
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
  const sorted = [...offers].sort((a, b) => a[sort] - b[sort])
  const horizon = Math.max(days, ...offers.map((q) => q.days), 10)
  const remaining = winner ? Math.round(budget * 100) - winner.total : 0

  const [peek, hover] = useState<number | null>(null)
  const [detail, inspect] = useState<(typeof offers)[number] | null>(null)
  const max = Math.max(1, ...scenarios.map((x) => x.bid?.total || 0))
  const focus = scenarios[(locked ? days : (peek ?? days)) - 1]
  const preview = focus.bid
  const ceiling = Math.round(budget * 100)
  const delta = preview && winner ? preview.total - winner.total : 0
  const faster = offers.filter(
    (q) => q.reason === "Eligible" && winner && q.days < winner.days
  )[0]
  const fastest = scenarios.find((x) => x.bid && x.bid.total <= ceiling)
  const cheapest = scenarios.find(
    (x) => x.bid && x.bid.total === scenarios[9].bid?.total
  )
  const blocked = offers.filter((x) => x.capacity >= qty && x.days <= days)[0]
  function choose(n: number) {
    if (!locked) {
      hover(null)
      deadline(n)
      failRequest("")
    }
  }
  return (
    <div className="fleet">
      <header>
        <b>
          <svg width="28" height="28" viewBox="0 0 28 28" fill="currentColor">
            <path d="M1 22 11 4h6L7 22zm9 0L20 4h6L16 22zm9 0 5-9 4 9z" />
          </svg>
          Fleet Sourcing
        </b>
        <span>Purchasing　 /　 RFQ-2048</span>
        <a href="https://github.com/vladislav77777/fleet-sourcing">Source ↗</a>
      </header>
      <main>
        <div className="title">
          <div>
            <p>Fleet maintenance　 /　 BRK-42</p>
            <h1>Brake kit sourcing</h1>
          </div>
          <div className="stage">
            {approved
              ? "Approved"
              : review
                ? "Awaiting approval"
                : busy
                  ? "Evaluating bids"
                  : "Draft request"}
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
                <h2>{po.agent.tool}</h2>
                <p>{po.agent.finding}</p>
                <p>Suggested check · {po.agent.advice}</p>
                <small>
                  {po.agent.model} · {po.agent.seconds}s
                </small>
              </article>
            )}
            <article className="chart">
              <TabGroup onChange={() => hover(null)}>
                <TabList>
                  <Tab>Cost by deadline</Tab>
                  <Tab>Delivery schedule</Tab>
                </TabList>
                <TabPanels>
                  <TabPanel>
                    <div className="chartTitle">
                      <div>
                        <small>
                          By day {focus.limit} ·{" "}
                          {preview?.supplier || "No supplier"}
                        </small>
                        <h2>{preview ? eur(preview.total) : "No bid"}</h2>
                      </div>
                      <span>
                        {!preview
                          ? "No qualifying bid"
                          : preview.total > ceiling
                            ? eur(preview.total - ceiling) + " over budget"
                            : delta < 0
                              ? "Save " + eur(-delta)
                              : delta > 0
                                ? eur(delta) + " more"
                                : remaining >= 0 && winner
                                  ? eur(remaining) + " under budget"
                                  : "Within budget"}
                      </span>
                    </div>
                    <div
                      className="plot"
                      onMouseLeave={() => hover(null)}
                      onBlur={() => hover(null)}
                      role="group"
                      aria-label="Select delivery deadline"
                    >
                      {scenarios.map(({ limit: n, bid }) => (
                        <button
                          key={n}
                          disabled={locked}
                          aria-pressed={days === n}
                          aria-label={
                            "Day " +
                            n +
                            ", " +
                            (bid
                              ? bid.supplier + " " + eur(bid.total)
                              : "no bid")
                          }
                          className={focus.limit === n ? "focus" : ""}
                          onKeyDown={(e) => {
                            if (
                              e.key === "ArrowLeft" ||
                              e.key === "ArrowRight"
                            ) {
                              e.preventDefault()
                              const next =
                                e.key === "ArrowLeft"
                                  ? e.currentTarget.previousElementSibling
                                  : e.currentTarget.nextElementSibling
                              if (next instanceof HTMLButtonElement)
                                next.focus()
                            }
                          }}
                          onMouseEnter={() => hover(n)}
                          onFocus={() => hover(n)}
                          onClick={() => choose(n)}
                        >
                          <div>
                            <i
                              className={
                                !bid
                                  ? "empty"
                                  : bid.total > ceiling
                                    ? "over"
                                    : ""
                              }
                              style={{
                                height: bid
                                  ? (100 * bid.total) / max + "%"
                                  : "7%",
                              }}
                            />
                          </div>
                          <b>{n}</b>
                        </button>
                      ))}
                    </div>
                    <div className="legend">
                      <span>Delivery deadline in days</span>
                      <span>
                        {locked
                          ? "Locked for review"
                          : "Select a day to update the order"}
                      </span>
                    </div>
                    {!locked && (
                      <div className="quick">
                        {fastest && (
                          <button onClick={() => choose(fastest.limit)}>
                            Fastest within budget · {fastest.limit}d
                          </button>
                        )}
                        {cheapest &&
                          cheapest.bid &&
                          cheapest.bid.total <= ceiling && (
                            <button onClick={() => choose(cheapest.limit)}>
                              Lowest cost · {cheapest.limit}d
                            </button>
                          )}
                      </div>
                    )}
                  </TabPanel>
                  <TabPanel>
                    <div className="schedule">
                      <p>Supplier lead times · deadline on day {days}</p>
                      {sorted.map((q, i) => (
                        <div key={i} className="lane">
                          <b>{q.supplier}</b>
                          <div>
                            <i
                              className={q.days > days ? "late" : ""}
                              style={{ width: (100 * q.days) / horizon + "%" }}
                            />
                            <em
                              style={{ left: (100 * days) / horizon + "%" }}
                            />
                          </div>
                          <span>{q.days} d</span>
                        </div>
                      ))}
                      {faster && winner && (
                        <p>
                          {faster.supplier} arrives {winner.days - faster.days}{" "}
                          days earlier for {eur(faster.total - winner.total)}{" "}
                          more.
                        </p>
                      )}
                    </div>
                  </TabPanel>
                </TabPanels>
              </TabGroup>
            </article>
            <article className="bids">
              <div className="row">
                <h2>
                  Supplier bids <small>({offers.length})</small>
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
              <div className="bid labels">
                <span>Supplier</span>
                <span>Available</span>
                <span>Lead time</span>
                <span>Total incl. freight</span>
                <span>Decision</span>
              </div>
              {sorted.map((q, i) => (
                <button
                  className={"bid " + (q === winner ? "best" : "")}
                  key={i}
                  onClick={() => inspect(q)}
                >
                  <b>
                    {q.supplier}
                    <small>
                      {eur(q.unit)} each · {eur(q.shipping)} freight
                    </small>
                  </b>
                  <span>{q.capacity} kits</span>
                  <span>{q.days} days</span>
                  <b>{eur(q.total)}</b>
                  <span className={q.reason === "Eligible" ? "ok" : "issue"}>
                    {q === winner ? "Best bid" : q.reason}　›
                  </span>
                </button>
              ))}
              {!offers.length && (
                <p className="row">
                  {qty ? "Enter a positive budget." : "Stock target met."}
                </p>
              )}
            </article>
          </section>
          <aside aria-live="polite">
            <div className="receipt">
              <small>
                {approved
                  ? "Approved order"
                  : review
                    ? "Review order"
                    : "Order estimate"}
              </small>
              <h2>{winner ? eur(winner.total) : "Order blocked"}</h2>
              {winner && (
                <>
                  <div className="gauge">
                    <i
                      style={{ width: (100 * winner.total) / ceiling + "%" }}
                    />
                  </div>
                  <span>
                    {eur(remaining)} left of {eur(ceiling)}
                  </span>
                </>
              )}
            </div>
            <div className="summary">
              <div className="depot">
                <b>{location} warehouse</b>
                <p>{stock} on hand · Target 150 kits</p>
              </div>
              {winner ? (
                <>
                  <dl>
                    <dt>Supplier</dt>
                    <dd>{winner.supplier}</dd>
                    <dt>Arrival</dt>
                    <dd>Day {winner.days}</dd>
                    <dt>Order quantity</dt>
                    <dd>{qty} kits</dd>
                  </dl>
                  <dl>
                    <dt>
                      {qty} × {eur(winner.unit)}
                    </dt>
                    <dd>{eur(qty * winner.unit)}</dd>
                    <dt>Freight</dt>
                    <dd>{eur(winner.shipping)}</dd>
                  </dl>
                  <div className="total">
                    Total <b>{eur(winner.total)}</b>
                  </div>
                  {failure && <p role="alert">{failure}</p>}
                  {busy ? (
                    <p role="status">
                      <i className="spinner" />
                      {review
                        ? "Recording approval…"
                        : "Checking prices and running Qwen. Allow up to a minute… " +
                          elapsed +
                          "s"}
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
                  <p>
                    {!qty
                      ? "No kits required."
                      : blocked
                        ? "Increase the budget by " +
                          eur(blocked.total - ceiling) +
                          " for " +
                          blocked.supplier +
                          "."
                        : fastest
                          ? "Earliest eligible delivery is day " +
                            fastest.limit +
                            "."
                          : "No supplier meets the stock and budget limits."}
                  </p>
                  {blocked && (
                    <button
                      className="outline"
                      onClick={() => limit(blocked.total / 100)}
                    >
                      Set budget to {eur(blocked.total)}
                    </button>
                  )}
                  {!blocked && fastest && (
                    <button
                      className="outline"
                      onClick={() => choose(fastest.limit)}
                    >
                      Use day {fastest.limit}
                    </button>
                  )}
                </>
              )}
              {!review && (
                <small>
                  Review sends bids and depot details to the server. Use sample
                  data only.
                </small>
              )}
              <small>Sandbox · No order is sent.</small>
            </div>
          </aside>
        </div>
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
                      : winner && detail.total > winner.total
                        ? eur(detail.total - winner.total) +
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
