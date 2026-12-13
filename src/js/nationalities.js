// Display names for people. Realm names are separate and still work in older searches.
// The Glantrian groups follow the ten principalities in the app's GAZ3 atlas.
/** @type {Array<[string, string, Array<[string, string?]>?]>} */
export const nationalityGroups = [
    ['Glantri', 'Glantrian', [
        ['Aalbanese','Aalban'], ['Glantrian (Belcadiz)','Belcadiz'],
        ['Glantrian (Bergdhoven)','Bergdhoven'], ['Glantrian (Blackhill)','Blackhill'],
        ['Boldavian','Boldavia'], ['Glantrian (Caurenze)','Caurenze'], ['Erewani','Erewan'],
        ['Klantyrian','Klantyre'], ['Krondaharian','Krondahar'],
        ['Averoignian','New Averoigne'], ['Glantrian (Glantri City)','Glantri City']
    ]],
    ['Karameikos','Karameikan',[['Traladaran','Traladara'],['Thyatian Karameikan'],['Mixed Karameikan']]],
    ['Alfheim','Alfheim native'],
    ['Alphatia','Alphatian'],
    ['Atruaghin Clans','Atruaghin'],
    ['Darokin','Darokinian'],
    ['Ethengar','Ethengarian'],
    ['Five Shires','Hin'],
    ['Ierendi','Ierendian',[['Makai']]],
    ['Minrothad Guilds','Minrothaddan'],
    ['Northern Reaches','Northlander',[['Ostlander','Ostland'],['Vestlander','Vestland'],['Soderfjorder','Soderfjord']]],
    ['Rockhome','Rockhome native'],
    ['Shadow Elves','Shadow Elf'],
    ['Thyatis','Thyatian',[['Hattian','Hattias'],['Kerendan'],['Nuari']]],
    ['Ylaruam','Ylari',[['Alasiyan','Alasiya'],['Makistani','Makistan'],['Nithian','Nithia']]]
];

const nationalityLookup = new Map();
const nationalityKey = name => String(name || '').trim().toLowerCase();
export const nationalityOptions = nationalityGroups.map(([realm,main,locals = []]) => {
    const choices = [[main,realm],...locals].map(([name,place]) => {
        const entry = { name, realm, main, place };
        for (const key of [name,place]) if (key) nationalityLookup.set(nationalityKey(key),entry);
        return { value:name, label:place && place !== realm && !name.includes('(') ? name + ' · ' + place : name };
    });
    return { label:realm, choices };
});
export function nationalityInfo(value) {
    const entry = nationalityLookup.get(nationalityKey(value));
    if (!entry) return { name:String(value || ''), realm:'', place:'', main:'' };
    return entry;
}
export function nationalityNames(value) {
    const {name,main} = nationalityInfo(value);
    return [...new Set([name,main].filter(Boolean))];
}
