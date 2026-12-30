import React from "react";
import { SkeletonStatus, SkeletonTable } from "./LoadingSkeleton";

const dollars = 1_000_000_000;
const usd = digits => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: digits,
});
const standard = usd(2), detailed = usd(4), exact = usd(9);

function Money({ value, detail = false }) {
  const amount = value / dollars;
  const precision = detail || amount < 0.01 ? detailed : standard;
  return <span title={exact.format(amount)}>
    {amount > 0 && amount < 0.0001 ? "<$0.0001" : precision.format(amount)}
  </span>;
}

function Balance({ data }) {
  const { spent, held, limit, remaining, daily, dailyLimit } = data;
  return <div className="ai-balance">
    <div className="ai-remaining">
      <strong><Money value={remaining}/></strong> remaining
    </div>
    <div className="ai-track" aria-hidden="true">
      <span style={{ width: spent / limit * 100 + "%" }}/>
      <span style={{ width: held / limit * 100 + "%" }}/>
    </div>
    <dl>
      <div><dt>Spent</dt><dd><Money value={spent}/></dd></div>
      {held > 0 && <div className="ai-held"><dt>On hold</dt><dd><Money value={held}/></dd></div>}
      <div><dt>Budget</dt><dd><Money value={limit}/></dd></div>
      <div><dt>Turns in 24 hours</dt><dd>{daily} of {dailyLimit}</dd></div>
    </dl>
  </div>;
}

export default function AiBudget({ usage }) {
  const data = usage?.aiBudget;
  return <section aria-labelledby="ai-spending" className="ai-spending">
    <header>
      <h3 id="ai-spending">AI spending</h3>
      {data && <small>Last {data.days} days</small>}
    </header>
    {!usage ? (
      <SkeletonStatus label="Loading AI spending"><SkeletonTable rows={2}/></SkeletonStatus>
    ) : !data ? (
      <p role="status">AI spending is unavailable.</p>
    ) : (
      <div className="ai-breakdown">
        <Balance data={data}/>
        {data.features.length === 0 ? <p>No AI usage in this period.</p> : (
          <table aria-label="AI spending by feature">
            <thead><tr><th scope="col">Feature</th><th scope="col">Calls</th><th scope="col">Spent</th></tr></thead>
            <tbody>{data.features.map(row => (
              <tr key={row.feature} className={row.calls == null ? "ai-opening" : undefined}>
                <td>{row.feature}</td>
                <td>{row.calls?.toLocaleString("en-US")}</td>
                <td>
                  <Money value={row.spent} detail/>
                  {row.held > 0 && <small className="ai-held"><Money value={row.held}/> held</small>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    )}
  </section>;
}
