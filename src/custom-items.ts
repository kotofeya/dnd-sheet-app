// Shared by every character in one data folder. A bad file must never be
// treated as an empty catalogue on the next save.
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

export const catalogueFile = 'magic-items.json';
type Design = {
    id: string;
    revision: string;
    item: Record<string, unknown>;
    draft?: Record<string, unknown>;
    tags: string;
    favourite: boolean;
};

function checkDesign(d: Design) {
    if (!d || typeof d.id !== 'string' || !/^[a-f0-9-]{36}$/.test(d.id) ||
        typeof d.revision !== 'string' || typeof d.tags !== 'string' ||
        !d.item?.magic || typeof d.item.name !== 'string' || !d.item.name.trim() ||
        (d.draft && (!['item','armour','shield','weapon','missile'].includes(String(d.draft.kind)) ||
        !Array.isArray(d.draft.powers)))) throw new Error('Invalid magic item design.');
}
export function readDesigns(root: string): Design[] {
    const file = path.join(root, catalogueFile);
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data?.designs)) throw new Error('Cannot read magic-items.json.');
    const designs: Design[] = data.designs;
    designs.forEach(checkDesign);
    if (new Set(designs.map(d => d.id)).size !== designs.length) throw new Error('Duplicate design IDs.');
    return designs;
}
function writeDesigns(root: string, designs: Design[]) {
    const file = path.join(root, catalogueFile);
    const tmp = file + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ designs }, null, 2), { encoding: 'utf8', flag: 'wx' });
    fs.renameSync(tmp, file);
}
export function changeDesign(root: string, change: { action: string; design: Design }) {
    const designs = readDesigns(root);
    const { action, design } = change;
    const index = designs.findIndex(d => d.id === design.id);
    if (action !== 'create' && (index < 0 || designs[index]?.revision !== design.revision))
        throw new Error('This design changed. Reopen My items and try again.');
    if (action === 'delete') designs.splice(index, 1);
    else {
        if (action !== 'create' && action !== 'update') throw new Error('Unknown catalogue action.');
        const next = { ...design, id: action === 'create' ? randomUUID() : design.id, revision: randomUUID() };
        checkDesign(next);
        if (action === 'create') designs.push(next);
        else designs[index] = next;
    }
    writeDesigns(root, designs);
    return designs;
}
export function mergeDesigns(from: string, target: string) {
    const source = readDesigns(from);
    if (!source.length) return;
    const existing = readDesigns(target);
    const added = source.filter(d => !existing.some(x => x.id === d.id));
    if (added.length) writeDesigns(target, existing.concat(added));
}
