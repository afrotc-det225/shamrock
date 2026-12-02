// Run from the dedicated production adapter project as the SHAMROCK custodian.
function inspectProductionBindings() {
  const project = ScriptApp.getScriptId();
  const account = Session.getEffectiveUser().getEmail();
  if (!account || Session.getActiveUser().getEmail() !== account) throw Error('Use the custodian account in the script editor.');
  const files = DriveApp.getFilesByName('SHAMROCK production bindings ' + project);
  if (!files.hasNext()) throw Error('Production bindings are missing.');
  const file = files.next();
  if (files.hasNext() || file.getOwner()?.getEmail() !== account || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      file.getEditors().some(user => user.getEmail() !== account) || file.getViewers().length ||
      file.getSize() > 32768) throw Error('Production bindings must be unique and custodian-private.');
  const config = JSON.parse(file.getBlob().getDataAsString());
  if (config.scriptId !== project || config.owner !== account || config.environment !== 'production') throw Error('Wrong production binding.');
  const roles = ['attendance', 'excusals', 'directory'];
  const ids = [config.mainId, config.backendId, config.managementId, ...roles.map(role => config.forms[role])];
  if (ids.some(id => typeof id !== 'string' || !/^[\w-]+$/.test(id)) || new Set(ids).size !== ids.length) throw Error('Invalid or duplicate binding.');
  const books = ids.slice(0, 3).map(id => {
    const book = SpreadsheetApp.openById(id);
    if (book.getId() !== id) throw Error('Workbook identity changed.');
    return {id, sheets: book.getSheets().map(sheet => sheet.getSheetId())};
  });
  const forms = roles.map(role => {
    const form = FormApp.openById(config.forms[role]);
    if (form.getId() !== config.forms[role] || form.getDestinationId() !== config.backendId) throw Error('Form or response destination changed.');
    return {role, id: form.getId(), destination: form.getDestinationId(), accepting: form.isAcceptingResponses(),
      items: form.getItems().map(item => {
        const result = {id: item.getId(), index: item.getIndex(), type: String(item.getType())};
        if (item.getType() === FormApp.ItemType.PAGE_BREAK) {
          const page = item.asPageBreakItem(), type = page.getPageNavigationType();
          result.continuation = type ? String(type) : null;
          result.target = type === FormApp.PageNavigationType.GO_TO_PAGE ? page.getGoToPage().getId() : null;
        }
        return result;
      })};
  });
  const receipt = {scriptId: project, generatedAt: new Date().toISOString(), books, forms,
    handlers: ScriptApp.getProjectTriggers().map(t => ({id:t.getUniqueId(), handler:t.getHandlerFunction()}))};
  DriveApp.createFile('SHAMROCK production binding receipt ' + project, JSON.stringify(receipt), MimeType.PLAIN_TEXT);
  console.log('Production workbooks, Form items, and section navigation verified. Receipt saved to your Drive.');
}
