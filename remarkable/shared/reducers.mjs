// Only pure model functions from the production app. Browser persistence,
// rendering and OAuth are not imported into the native runtime.
export { reduceEvents } from '../../web/src/library.js';
export { reduceFolders, mergeFolderEvents, cleanFolderName, cleanFolderEvent, folderPath } from '../../web/src/folder-model.js';
export { matchesStudy, sortStudy } from '../../web/src/study.js';
export { cleanSectionOperation } from '../../web/src/section-model.js';

// The first start and a folder's structure again: the same notebooks as in the other apps.
import { PERSONAS, starterPlan, structurePlan, originalPlan, templateOf, planEvents } from '../../web/src/starter-notebooks.js';
import { WELCOME_ART, DRAWN } from '../../web/src/welcome-art.js';
import { parseLine, parseInline, numberLines, listMark } from '../../web/src/text-blocks.js';
export const workspaces = () => PERSONAS.map(p => ({ id: p.id, name: p.name, line: p.line, art: DRAWN[p.id][0], shelf: [
    ...p.loose.map(b => ({ symbol: 'notebook', name: b.title })), ...p.folders.map(([name]) => ({ symbol: 'folder', name }))] }));
export const welcomeArt = () => WELCOME_ART.map(([color, width, points]) => ({ color, width: width / 1e5, points: points.map(v => v / 1e4) }));
export const folderTemplate = ({ id, docs }) => ({ template: templateOf(id, docs) });
/** { persona } for a new person, { copy, original } for a folder as it first came, { copy, docs, template } as it is now. */
export const newNotebooks = ({ persona = null, copy = null, original = '', docs = [], template = '', clock }) =>
    planEvents(copy === null ? starterPlan(persona, { device: 'remarkable' }) : original ? originalPlan(copy, original) : structurePlan(copy, docs, template), { uuid: () => __somPlatform.uuid(), clock });
/** Typed text as lines to paint: headings, lists, to-dos, bold and underlined words. */
export const textLines = ({ text }) => numberLines(text.split('\n').map(parseLine)).map(l => ({
    level: l.level, list: l.list || '', depth: l.depth || 0, done: !!l.done, mark: l.list === 'number' ? listMark(l.n, l.depth) : '', runs: parseInline(l.text) }));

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
