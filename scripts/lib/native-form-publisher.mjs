// One Google batch per original Form. A lost acknowledgment is resolved by
// comparing the current Google document with the reviewed before/after images.
import { importDigest } from './import-capture.mjs';

export async function publishClosedForm({ plan, formId, planSha256, read, apply }) {
  if (!formId || formId !== plan.target.formId || planSha256 !== importDigest(plan))
    throw new Error('Form target or approved plan digest differs');

  function inspect(form) {
    const state = form.publishSettings?.publishState;
    if (!state || state.isAcceptingResponses === true || importDigest(form.publishSettings) !== plan.publishSettingsHash ||
        form.formId !== formId || form.responderUri !== plan.target.responderUri ||
        (form.linkedSheetId ?? null) !== plan.target.linkedSheetId)
      throw new Error('Expected the original closed Form and its original response destination');
    if (importDigest(form.items) === plan.expectedItemsHash &&
        importDigest({ info: form.info, settings: form.settings }) === plan.expectedEnvelopeHash)
      return 'applied';
    if (form.revisionId === plan.batch.writeControl.requiredRevisionId &&
        importDigest(form) === plan.originalMetadataHash)
      return 'ready';
    throw new Error('Form differs from both approved states');
  }

  const before = await read(formId);
  if (inspect(before) === 'ready') {
    try {
      await apply(formId, plan.batch);
    } catch {
      const state = inspect(await read(formId));
      if (state !== 'applied') throw new Error('Google did not apply the Form batch. The original is still closed.');
    }
  }
  const after = await read(formId);
  if (inspect(after) !== 'applied' || importDigest(before.publishSettings) !== importDigest(after.publishSettings))
    throw new Error('Google Form publication readback differs');
  return { formId, revisionId: after.revisionId, planSha256, itemsSha256: importDigest(after.items) };
}

export function attendanceNavigationPlan(plan, form, scriptId) {
  if (!scriptId || form.formId !== plan.target.formId || (form.linkedSheetId ?? null) !== plan.target.linkedSheetId ||
      form.publishSettings?.publishState?.isAcceptingResponses === true ||
      importDigest(form.publishSettings) !== plan.publishSettingsHash || importDigest(form.items) !== plan.expectedItemsHash)
    throw new Error('Expected the reviewed closed Attendance Form after its REST publication');
  const id = item => {
    if (!/^[a-f0-9]{1,8}$/i.test(item.itemId)) throw new Error('Invalid Google item identity');
    return Number.parseInt(item.itemId, 16);
  };
  const itemIds = form.items.map(id);
  const rosterExits = [];
  let section = null;
  let questions = [];
  for (const item of form.items) {
    if (item.pageBreakItem) {
      if (section !== null && questions.length && questions.every(q => q.questionItem?.question?.choiceQuestion?.type === 'CHECKBOX'))
        rosterExits.push([section, id(item)]);
      section = id(item);
      questions = [];
    } else {
      questions.push(item);
    }
  }
  return {scriptId, formId:form.formId, itemIds, rosterExits};
}
