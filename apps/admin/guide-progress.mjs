const isWelcomeFlag = id => id === "offered" || id === "deferred";
const guideIds = ["cadet", "crosstown", "flight", "squadron", "administrator"];

export function normalizeGuideProgress(value) {
  const progress = {};
  if (value?.offered === true) progress.offered = true;
  if (value?.deferred === true) progress.deferred = true;
  for (const id of guideIds) {
    const entry = value?.[id];
    if (Number.isInteger(entry?.step) && entry.step >= 0 && entry.step < 32 &&
        typeof entry.complete === "boolean") {
      progress[id] = entry.complete ? {step:0, complete:true} : {step:entry.step, complete:false};
    }
  }
  return progress;
}

// Dismissal and completion are permanent. Keep the furthest step reached when
// browsers report progress out of order or import a legacy browser bookmark.
export function mergeGuideProgress(...sources) {
  const progress = {};
  for (const source of sources) {
    for (const [id, update] of Object.entries(normalizeGuideProgress(source))) {
      const saved = progress[id];
      if (isWelcomeFlag(id) || update.complete || (!saved?.complete && (!saved || update.step > saved.step)))
        progress[id] = update;
    }
  }
  return progress;
}

export function unsavedGuideProgress(progress, saved) {
  return Object.fromEntries(Object.entries(progress).filter(([id, entry]) =>
    isWelcomeFlag(id) ? !saved[id] :
      !saved[id]?.complete && (entry.complete || !saved[id] || entry.step > saved[id].step)));
}
