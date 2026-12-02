// Call before each production write using independently read provider and database state.
import {importDigest} from './import-capture.mjs';

export function assertProductionImportTarget(plan, target, observed, reviewedHash) {
  const {executionSha256, ...body} = plan;
  if (executionSha256 !== reviewedHash || importDigest(body) !== executionSha256 ||
      plan.environment !== 'production' || plan.requiredSchemaVersion !== 19 ||
      !/^[a-f0-9]{40}$/.test(plan.sourceCommit) || !plan.requirements.productionAllowed) {
    throw Error('Unverified production import plan.');
  }
  if (!target || !observed || target.environment !== 'production' ||
      observed.environment !== 'production' || target.name !== 'shamrock' ||
      !['name', 'accountId', 'databaseId'].every(key =>
        typeof target[key] === 'string' && target[key].length > 0 && target[key] === observed[key]) ||
      target.generation !== plan.generation || observed.generation !== plan.generation ||
      observed.schemaVersion !== plan.requiredSchemaVersion || observed.acceptingCommands !== false ||
      observed.notificationMode !== 'suppressed' || observed.dailyRecipientBudget !== 0) {
    throw Error('Production import target or command fence changed.');
  }
}
