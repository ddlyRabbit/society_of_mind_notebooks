// Only pure model functions from the production app. Browser persistence,
// rendering and OAuth are not imported into the native runtime.
export { reduceEvents } from '../../web/src/library.js';
export { reduceFolders, mergeFolderEvents, cleanFolderName, cleanFolderEvent, folderPath } from '../../web/src/folder-model.js';
export { matchesStudy, sortStudy } from '../../web/src/study.js';
export { cleanSectionOperation } from '../../web/src/section-model.js';

import { labelledText, suggestedFields } from '../../web/src/meeting-details.js';

// Use companion speaker aliases and suggestions for display only. Never write
// a derived heading back into a hand-edited meeting.
export function meetingDisplay(records) {
    const header = records.meetingInfo?.header || {};
    const defaults = suggestedFields(records);
    const field = key => String(header[key] || header.read?.[key] ||
        (!header.manual?.[key] && !header.ink?.[key]?.length && defaults[key]) || '').trim();
    const lines = Object.values(records.meetingText || {}).map(row => ({
        recordingId: row.recordingId, startMs: row.startMs, text: labelledText(row, records)
    }));
    return { title: field('title'), participants: field('participants'), lines };
}
