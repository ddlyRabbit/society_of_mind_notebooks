// Only pure model functions from the production app. Browser persistence,
// rendering and OAuth are not imported into the native runtime.
export { reduceEvents } from '../../web/src/library.js';
export { reduceFolders, mergeFolderEvents, cleanFolderName, cleanFolderEvent, folderPath } from '../../web/src/folder-model.js';
export { matchesStudy, sortStudy } from '../../web/src/study.js';
export { cleanSectionOperation } from '../../web/src/section-model.js';

// Resolve names at read time, so editing the roster updates old paragraphs
// without rewriting the original meeting text or the manually entered header.
import { labelledText, suggestedFields } from '../../web/src/meeting-details.js';
export function meetingDisplay(records) {
    const lines = Object.values(records.meetingText || {}).map(row => ({
        recordingId: row.recordingId, startMs: row.startMs, text: labelledText(row, records)
    }));
    // Mirror meeting-header.js without pulling its DOM and PDF dependencies into Qt.
    const header = records.meetingInfo?.header || {};
    const defaults = suggestedFields(records);
    const field = key => String(header[key] || header.read?.[key] ||
        (!header.manual?.[key] && !header.ink?.[key]?.length && defaults[key]) || '').trim();
    return { title: field('title'), participants: field('participants'), lines };
}
