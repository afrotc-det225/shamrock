import {storeEnvironment, validControlStoreBinding} from "./site.mjs";
import { PanelError } from "../errors.mjs";

export const controlStoreName = (origin, generation) =>
  `shamrock-panel:${origin}:${generation}:v1`;

// The binding is private to the staging Worker. Browser requests never supply
// SQL, the object name, its environment, or its bootstrap payload.
export function panelControlStore(env) {
  env = storeEnvironment(env);
  const generation = Number(env.GENERATION);
  if (!validControlStoreBinding(env) || !env.AUTH_STORE?.getByName)
    throw new PanelError("AUTH_STORE_UNAVAILABLE", "Sign-in is temporarily unavailable. Please try again later.", 503);
  const stub = env.AUTH_STORE.getByName(controlStoreName(env.APP_ORIGIN, generation));
  const call = async (method, ...args) => {
    try { return await stub[method](...args); }
    catch {
      // Provider or SQL details can contain private control-state context.
      throw new PanelError("AUTH_STORE_UNAVAILABLE", "Sign-in is temporarily unavailable. Please try again later.", 503);
    }
  };
  const statement = (sql, values = []) => ({
    sql, values,
    bind: (...next) => statement(sql, next),
    run: async () => (await call("execute", [{sql, values}]))[0],
    all: async () => (await call("execute", [{sql, values}]))[0],
    first: async () => (await call("execute", [{sql, values}]))[0].results[0] ?? null,
  });
  return {
    resources: input => call("resources",input),
    semesterDraft: input => call("semesterDraft",input),
    semesterWork: input => call("semesterWork",input),
    semesterTick: input => call("semesterTick",input),
    publisherStatus: () => call("publisherStatus"),
    recordPublisherReport: report => call("recordPublisherReport",report),
    account: async input => {
      const result=await call("account",input);
      if(!result.ok)throw new PanelError(result.code,result.message,result.status);
      return result.value;
    },
    feedbackDraftKeys: scopes => call("feedbackDraftKeys",scopes),
    guideProgress: (account, changes = null) => call("guideProgress", account, changes),
    prepare: sql => statement(sql),
    batch: statements => call("execute", statements.map(({sql, values}) => ({sql, values}))),
    repositoryJob: input => call("repositoryJob",input),
    assistantTool: input => call("assistantTool",input),
    aiBudget: () => call("aiBudget"),
    analytics: () => call("analytics"),
    recordMetric: input => call("recordMetric",input),
    reserveAssistant: (kind,receipt) => call("reserveAssistant",kind,receipt),
    settleAssistant: (id,at,cost) => call("settleAssistant",id,at,cost),
    status: () => call("status"),
  };
}
