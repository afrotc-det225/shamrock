// Substitute for the original bound project's index file only during the
// single-writer handoff. Keep the original project, manifest and trigger IDs.
// Existing Form destinations still receive Google's own raw response rows.
function onOpen() {
  SpreadsheetApp.getUi().createMenu('SHAMROCK').addItem('Open SHAMROCK', 'openShamrockPanel').addToUi();
}
function onBackendOpen() { onOpen(); }
function onFrontendOpen() { onOpen(); }

function openShamrockPanel() {
  const link = '<a href="https://shamrock.det225.workers.dev/" target="_blank" rel="noopener">Open SHAMROCK</a>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(link).setWidth(220).setHeight(60), 'SHAMROCK');
}

function onAttendanceFormSubmit() {}
function onExcusalsFormSubmit() {}
function onDirectoryFormSubmit() {}
function onFrontendEdit() {}
function onBackendEdit() {}
function onExcusalsManagementEdit() {}
function sendDailyEventAttendanceNotices() {}
function sendSundayAttendanceCloseout() {}
function reconcilePendingDirectoryEdits() {}
function cleanupExpiredTransitionArchivesV2() {}
