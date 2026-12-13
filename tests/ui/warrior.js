// Run with Electron. The layout preload uses a read-only API and this character lives in memory.
const { app,BrowserWindow } = require('electron');
const path = require('path');
const { ROOT } = require('./fixture');
app.setPath('userData',path.join(app.getPath('temp'),'mystara-warrior-test'));
async function exercise() {
    const wait = ms=>new Promise(r=>setTimeout(r,ms));
    const a=await import('./js/app.js'), magic=await import('./js/magic.js'), arc=await import('./js/arcana.js');
    const q=s=>document.querySelector(s);
    const check=(ok,msg)=>{if (!ok) throw Error(msg);};
    const click=label=>{
        const b=[...document.querySelectorAll('#arcana-mentor-card button')].find(el=>el.textContent.trim()===label);
        check(b,'Missing button '+label);
        b.click();
    };
    async function submit(obj) {
        for(let i=0;i<50&&!q('#notes-form-modal');i++) await wait(25);
        for (const [key,val] of Object.entries(obj)) {
            check(q('#nf-'+key),'Missing field '+key);
            q('#nf-'+key).value=val;
        }
        q('#notes-form-modal [data-act=ok]').click();
        await wait(80);
    }
    q('#roster-modal .icon-btn')?.click();
    a.loadCharacterToUI({name:'Arcane test',characterClass:'Fighter',level:15,experiencePoints:1200000,
        abilities:Object.fromEntries(['strength','intelligence','wisdom','constitution','dexterity','charisma'].map(k=>[k,{score:16,modifier:2}]))});
    const c=window.currentCharacter;
    const sub=q('#char-subclass');
    sub.value='Arcane Warrior';
    sub.dispatchEvent(new Event('change',{bubbles:true}));
    await wait(100);
    a.switchTab('tab-arcana');
    const m=c.arcana.mentor;
    check(m.apprentice && !magic.getCasterProfile(c).effectiveLevel,'Initial apprenticeship');
    click('Edit pact');
    await submit({name:'Anya',rank:'20',pact:'Service'});
    const cal=await import('./js/calendar.js');
    const study=key=>cal.activeStudies().find(x=>x.key===key);
    check(study('apprenticeship'),'Apprenticeship missing');
    study('apprenticeship').add(210);
    arc.renderArcana();
    click('Complete training');
    check(magic.getCasterProfile(c).effectiveLevel===1,'Training failed');
    check(q('#arcana-mentor-card .tally[aria-label="Spell learning chances"]').textContent.includes('Level 1 31%'),'Learning lookup missing');
    click('Record skills');
    await submit({ability:'dexterity',tradition:'Glantri'});
    check(c.skills.some(s=>s.skillId==='arcane_magic'),'Missing skill');
    a.switchTab('tab-spellbook');
    magic.openCompendiumModal();
    const spell=magic.magCompendiumSpells().find(s=>s.level===1);
    magic.pickCompendiumSpell(spell.id);
    check(q('#compendium-list').textContent.includes('Learn 31%') && q('#compendium-preview').textContent.includes('Learn 31%'),'Missing spell picker chances');
    magic.markCompendiumSpell(spell.id,true);
    const adding=magic.addSpellFromCompendium();
    await submit({method:'mentor',terms:'A quest'});
    await adding;
    a.switchTab('tab-arcana');
    check(!c.spellbook?.knownSpellIds?.includes(spell.id) && m.spells.length===1,'Bypassed study');
    study('mentor:'+m.spells[0].id).add(8);
    arc.renderArcana();
    check(q('#arcana-mentor-card').textContent.includes('Learn 31%'),'Wrong mentor chance');
    click('Failed');
    click('Retry');
    check(q('#arcana-mentor-card').textContent.includes('Learn 36%'),'Missing retry bonus');
    study('mentor:'+m.spells[0].id).add(8);
    arc.renderArcana();
    click('Learned');
    check(c.spellbook.knownSpellIds.includes(spell.id),'Missing learned spell');
    const book=c.spellbook;
    Object.assign(book.warriorSources[spell.id],{formula:'unverified',risk:5});
    (book.preparedSpells ||= {})[spell.id]=1;
    const first=magic.toggleSpellCast(spell.id,0);
    await submit({outcome:'flawed'});
    await first;
    check(!book.preparedSpells[spell.id] && !book.castSpells[spell.id] && m.spells[0].status==='flawed','Bad formula consumed a copy');
    click('Retry');
    study('mentor:'+m.spells[0].id).add(8);
    arc.renderArcana();
    click('Learned');
    check(!book.warriorSources[spell.id].formula,'Retry still flawed');
    click('Mentor died');
    await submit({note:'Lost'});
    c.level=19;
    check(magic.getCasterProfile(c).effectiveLevel===1,'Progress during pause');
    arc.renderArcana();
    click('New mentor');
    await submit({name:'Second',rank:'25'});
    c.level=21;
    check(magic.getCasterProfile(c).effectiveLevel===2 && m.lost===4,'Incorrect replacement');
    a.switchTab('tab-overview');
    check(q('#ov-magic').textContent.includes('Second'),'Missing overview');
    c.level=35;
    a.switchTab('tab-arcana');
    const research=await import('./js/arcana-research.js');
    const project={id:'test',kind:'spell',name:'My experiment',level:1,source:'new',isNew:true,status:'active',days:8,gold:1000,writingDays:3};
    c.arcana.research.push(project);
    research.resolveResearch('test',true);
    const writing=m.spells.find(s=>s.project==='test');
    const discovered=()=>book.customSpells?.some(s=>s.name===project.name);
    check(writing && !discovered(),'Missing transcription');
    study('mentor:'+writing.id).add(6);
    arc.renderArcana();
    click('Finish writing');
    check(discovered(),'Missing researched spell');
    return 'Arcane Warrior checks passed';
}
app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,width:700,height:500,webPreferences:{
        preload:path.join(__dirname,'preload.js'),sandbox:false,backgroundThrottling:false}});
    win.webContents.on('console-message',(_e,level,msg)=>{if(level>=3)console.error(msg);});
    await win.loadFile(path.join(ROOT,'src','index.html'));
    await new Promise(r=>setTimeout(r,750));
    console.log(await win.webContents.executeJavaScript('('+exercise.toString()+')()'));
}).catch(err=>{console.error(err);process.exitCode=1;}).finally(()=>app.quit());
