// Only pure model functions from the production app. Browser persistence,
// rendering and OAuth are not imported into the native runtime.
export { reduceEvents } from '../../web/src/library.js';
export { reduceFolders, mergeFolderEvents, cleanFolderName, cleanFolderEvent, folderPath } from '../../web/src/folder-model.js';
export { matchesStudy, sortStudy } from '../../web/src/study.js';
export { cleanSectionOperation } from '../../web/src/section-model.js';

// The first start and a folder's structure again: the same notebooks as in the other apps.
import { PERSONAS, starterPlan, structurePlan, originalPlan, templateOf, planEvents } from '../../web/src/starter-notebooks.js';
import { WELCOME_ART, DRAWN } from '../../web/src/welcome-art.js';
import { mergeText, mergeCells, BOTH_KEPT } from '../../web/src/keep-both.js';
import { readCells, writeCells, parseLine, formatLine, parseInline, writeInline, numberLines, listMark } from '../../web/src/text-blocks.js';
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

/** A typed note that is longer than its page, by the rules of splitOverflow in web/src/objects.js. line: the stored line that no longer
 * fits, at: how much of its shown text still does. */
export const splitText = ({ text, line, at }) => {
    const all = text.split('\n'), one = parseLine(all[line]), whole = !at || one.list && line > 0;
    // A list item moves whole; only one too long for a page is divided.
    if (whole) return { first: all.slice(0, line).join('\n'), rest: all.slice(line).join('\n') };
    const above = [], below = []; let seen = 0;
    for (const r of parseInline(one.text)) {
        const cut = Math.max(0, Math.min(r.text.length, at - seen)); seen += r.text.length;
        if (cut) above.push({ ...r, text: r.text.slice(0, cut) });
        if (cut < r.text.length) below.push({ ...r, text: r.text.slice(cut) });
    }
    const last = above[above.length - 1]; if (last) last.text = last.text.replace(/\s+$/, '');
    const part = runs => formatLine({ ...one, text: writeInline(runs) });
    return { first: [...all.slice(0, line), part(above)].join('\n'), rest: [part(below), ...all.slice(line + 1)].join('\n') };
};

/** What was typed into a note that became newer meanwhile: only that goes onto the newest words, and where both changed the same spot
 * both stay. was: the words it was opened with. columns: for a table, whose cells are put together one by one. */
export const keepBoth = ({ was, now, typed, columns = 0 }) => {
    const r = columns ? mergeCells(...[was, now, typed].map(t => readCells(t, columns))) : mergeText(was, now, typed);
    return { text: columns ? writeCells(r.rows) : r.text, said: r.both ? BOTH_KEPT : '' };
};

// Extra space, both ways, by the rules of the other apps. pages: the one the finger is on and those after it, each
// {things: [{top, bottom, at, n}], size: [w, h], held}. rows: 0 only looks; more opens, less closes.
import { openPlan, closePlan, emptyAround, lineAt } from '../../web/src/page-space.js';
import { rowShare } from '../../web/src/paper.js';
export const space = ({ pages, page, y, rows, last }) => {
    const row = rowShare(page), line = lineAt(pages[0].things, y), around = emptyAround(pages, line, row);
    if (!rows) return { line, row, up: around.rows, edge: around.edge };
    const plan = rows > 0 ? openPlan(pages, line, rows * row, row) : closePlan(pages, line, Math.min(-rows, around.rows) * row, row, last);
    return { line, row, add: plan.add ?? null, news: plan.news ?? 0, removes: plan.removes ?? [], fixed: plan.fixed,
        jobs: plan.jobs.map(j => ({ from: j.from, to: j.to, by: j.by, things: j.things.map(t => t.n) })) };
};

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
