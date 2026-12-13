import { RC_MAGIC_ITEMS } from './items-data.js';
// Mystara Extra Rules Compendium, New Classes — Arcane Warrior.
import { getEffectiveScore } from './paperdoll.js';

export function warriorClass(ch) {
    return ch?.characterClass === 'Fighter' && ch.subClass === 'Arcane Warrior';
}
export function warriorProgress(ch) {
    const fighter = Number(ch.level), start = Number(ch.arcaneWarriorStartLevel ?? 9);
    const m = ch.arcana?.mentor || {};
    const valid = warriorClass(ch) && Number.isInteger(start) && start >= 9 && start <= fighter && start <= 36;
    const required = valid ? 14*start : 0;
    // Old sheets predate the apprenticeship clock. Never take existing training away.
    const pending = m.apprentice === true;
    const days = pending ? Math.max(0,Number(m.days)||0) : required;
    const lost = Math.max(0,Math.floor(Number(m.lost)||0));
    const stopped = Math.min(fighter,Number(m.stoppedAt)||fighter);
    const at = n => Math.max(1,1+Math.floor((n-start-lost)/2));
    const paused = valid && !m.freed && (m.dead || m.broken) && (pending || at(stopped)<9);
    const gap = paused ? fighter-stopped : 0;
    const level = valid && !pending ? at(fighter-gap) : 0;
    const cap = Math.max(0,Math.min(9,getEffectiveScore(ch,'intelligence')-10));
    return { valid, fighter,start,required,pending,days,lost,gap,paused:!!paused,level,cap,
        independent:level>=9, next:start+lost+gap+2*level, unlock:start+lost+gap+16 };
}
export function warriorResearchAllowed(ch) {
    return !warriorClass(ch) || warriorProgress(ch).independent;
}
export function warriorMentorChange(ch,event) {
    const m=ch.arcana.mentor, p=warriorProgress(ch);
    if (event==='replace') {
        m.lost=p.lost+p.gap;
        delete m.stoppedAt;
        m.dead=false;
        m.broken=false;
        m.freed=false;
    } else if (event==='release') {
        if (!p.independent) return false;
        m.freed=true;
    } else if (event==='death' || event==='break') {
        if (!p.independent && !m.freed) m.stoppedAt ??= p.fighter;
        m[event==='death'?'dead':'broken']=true;
    }
    return true;
}
export function warriorRequirements(ch) {
    const skills=ch.skills || [];
    const named=(id,name)=>skills.find(s=>s.skillId===id || s.name?.trim().toLowerCase()===name);
    const instinct=named('fighting_instinct','fighting instinct');
    const arcane=named('arcane_magic','arcane magic');
    const strength=skills.find(s=>s!==instinct && s!==arcane && s.ability==='strength');
    return {instinct,arcane,strength};
}
export function warriorCanStudy(ch) {
    const p=warriorProgress(ch);
    return p.valid && !p.paused && !ch.arcana?.mentor?.freed && !ch.arcana?.mentor?.dead && !ch.arcana?.mentor?.broken;
}
export function warriorStudyDays(sp) {
    return sp.method==='research' ? 2*Math.max(1,Number(sp.writingDays)||1) : 7+Number(sp.level);
}
export function warriorStudyActive(ch,sp) {
    if (!warriorClass(ch)) return true;
    if (sp.method==='research') return warriorResearchAllowed(ch);
    if (sp.method==='solo' && warriorResearchAllowed(ch)) return true;
    return warriorCanStudy(ch) && !warriorProgress(ch).pending;
}
export function warriorFormula(book,id) {
    return book?.warriorSources?.[id]?.formula;
}

export function warriorItemNote(ch,it) {
    if (!warriorClass(ch) || !it) return '';
    const item=it.catalogId ? RC_MAGIC_ITEMS.find(i=>i.id===it.catalogId) : it;
    const by=String(it.usableBy || item?.usableBy || '');
    const scroll=/^scroll_spell_[123]$/.test(it.catalogId || it.id || '') ||
        ((it.group==='scroll'||item?.group==='scroll') && /magic-user|arcane/i.test(by));
    if (!scroll && !/magic[- ]?users?|arcane/i.test(by)) return '';
    if (!warriorProgress(ch).level) return 'Arcane use requires completed training';
    return scroll ? 'If arcane · Read Magic required · 10% failure (Roll20)' : 'Arcane item · 10% malfunction (Roll20)';
}
