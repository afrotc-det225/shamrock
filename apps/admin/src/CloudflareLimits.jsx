import React from "react";

// Published Workers plan terms. The usage charts cover one database, not the whole account.
const usage = [
  ["Worker requests", "100,000", "10 million"],
  ["D1 rows read", "5 million", "25 billion"],
  ["D1 rows written", "100,000", "50 million"],
  ["KV keys read", "100,000", "10 million"],
  ["KV keys written", "1,000", "1 million"],
  ["Durable Object requests", "100,000", "1 million"],
];

const resources = [
  ["D1 maximum per database", "500 MB", "10 GB"],
  ["D1 maximum per account", "5 GB", "1 TB"],
  ["D1 storage included", "5 GB", "5 GB"],
  ["KV storage included", "1 GB", "1 GB"],
  ["CPU per HTTP request", "10 ms", <>30 s default<small>5 min max</small></>],
];

const sources = [
  ["Workers pricing", "workers/platform/pricing"],
  ["Workers limits", "workers/platform/limits"],
  ["D1 pricing", "d1/platform/pricing"],
  ["D1 limits", "d1/platform/limits"],
  ["KV", "kv/platform/pricing"],
  ["Durable Objects", "durable-objects/platform/pricing"],
];

function PlanTable({ title, rows, metered = false }) {
  return (
    <table aria-label={title}>
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col">Free{metered && <small>Daily limit</small>}</th>
          <th scope="col">Paid{metered && <small>Included monthly</small>}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, free, paid]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{free}</td>
            <td>{paid}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CloudflareLimits() {
  return (
    <section className="cloudflare-limits" aria-labelledby="cloudflare-limits">
      <h3 id="cloudflare-limits">Cloudflare limits</h3>
      <div className="cloudflare-plans">
        <PlanTable title="Account usage" rows={usage} metered />
        <PlanTable title="Storage and CPU" rows={resources} />
      </div>
      <p>Free daily limits reset at midnight UTC. Workers Paid bills extra usage above the included amounts each billing month.</p>
      <nav aria-label="Cloudflare documentation">
        {sources.map(([label, path]) => (
          <a key={path} href={`https://developers.cloudflare.com/${path}/`} target="_blank" rel="noreferrer">{label}</a>
        ))}
      </nav>
    </section>
  );
}
