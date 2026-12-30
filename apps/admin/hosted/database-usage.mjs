// Cloudflare's per-database daily totals include the website, Google adapter and other clients.
const query = `query DailyD1($account: string!, $database: string!, $start: Date!, $end: Date!) {
  viewer { accounts(filter:{accountTag:$account}) { days:d1AnalyticsAdaptiveGroups(
    limit:7, filter:{databaseId:$database,date_geq:$start,date_leq:$end}, orderBy:[date_ASC]
  ) { dimensions {date} sum {rowsRead rowsWritten} } } }
}`;
export async function databaseUsage(env, now = Date.now(), fetcher = fetch) {
  if (!env.CF_ANALYTICS_TOKEN || !env.CF_ANALYTICS_ACCOUNT_ID || !env.CF_ANALYTICS_DATABASE_ID)
    return { state: "unconfigured" };
  const day = 86400000,
    start = Math.floor(now / day) * day - 6 * day;
  const dates = Array.from({ length: 7 }, (_, i) => new Date(start + i * day).toISOString().slice(0, 10));
  try {
    const response = await fetcher("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      // Workers supports manual redirects. Reject 3xx below before forwarding a credential.
      redirect: "manual",
      headers: { authorization: "Bearer " + env.CF_ANALYTICS_TOKEN, "content-type": "application/json" },
      body: JSON.stringify({
        query,
        variables: {
          account: env.CF_ANALYTICS_ACCOUNT_ID,
          database: env.CF_ANALYTICS_DATABASE_ID,
          start: dates[0],
          end: dates[6],
        },
      }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return { state: "unavailable" };
    const body = await response.json(),
      groups = body.data?.viewer?.accounts?.[0]?.days;
    if (body.errors?.length || !Array.isArray(groups)) return { state: "unavailable" };
    const totals = new Map();
    for (const {
      dimensions: { date },
      sum: { rowsRead, rowsWritten },
    } of groups) {
      if (
        !dates.includes(date) ||
        totals.has(date) ||
        ![rowsRead, rowsWritten].every((n) => Number.isSafeInteger(n) && n >= 0)
      )
        return { state: "unavailable" };
      totals.set(date, { rowsRead, rowsWritten });
    }
    return {
      state: "ready",
      days: dates.map((date) => ({ date, ...(totals.get(date) ?? { rowsRead: null, rowsWritten: null }) })),
    };
  } catch {
    return { state: "unavailable" };
  }
}
