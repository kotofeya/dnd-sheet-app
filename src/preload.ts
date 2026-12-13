import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
    getCharactersList: (details = false) => ipcRenderer.invoke('get-characters-list', details),
    updateRosterProfile: (file: string, patch: unknown) => ipcRenderer.invoke('update-roster-profile', file, patch),
    loadCharacterData: (filename: string) => ipcRenderer.invoke('load-character-data', filename),
    // Resolves to { filename, id } once the file is safely on disk; rejects on failure.
    saveCharacter: (payload: unknown) => ipcRenderer.invoke('save-character', payload),
    deleteCharacter: (filename: string) => ipcRenderer.invoke('delete-character', filename),
    // Version history: restore points kept by the main process before overwriting a save.
    listCharacterVersions: (filename: string) => ipcRenderer.invoke('list-character-versions', filename),
    loadCharacterVersion: (filename: string, versionFile: string) => ipcRenderer.invoke('load-character-version', filename, versionFile),
    showConfirm: (message: string) => ipcRenderer.invoke('show-confirm', message),
    // Parties: members, shared treasury and notes (parties.json beside the characters folder).
    getDesigns: () => ipcRenderer.invoke('get-designs'),
    changeDesign: (change: unknown) => ipcRenderer.invoke('change-design', change),
    getParties: () => ipcRenderer.invoke('get-parties'),
    // Backups of all characters (weekly, before level-ups, or on demand), in the backups folder.
    listBackups: () => ipcRenderer.invoke('list-backups'),
    backupAll: (reason?: string) => ipcRenderer.invoke('backup-all', reason),
    backupCharacter: (filename: string, reason: string) => ipcRenderer.invoke('backup-character', filename, reason),
    loadBackupFile: (folder: string, file: string) => ipcRenderer.invoke('load-backup-file', folder, file),
    openBackupsFolder: (folder?: string) => ipcRenderer.invoke('open-backups-folder', folder),
    saveParties: (data: unknown) => ipcRenderer.invoke('save-parties', data),
    // The characters folder: where it is, choosing another (e.g. in OneDrive), opening it.
    dataFolderInfo: () => ipcRenderer.invoke('data-folder-info'),
    chooseDataFolder: () => ipcRenderer.invoke('choose-data-folder'),
    setDataFolder: (folder: string | null, bring: boolean) => ipcRenderer.invoke('set-data-folder', folder, bring),
    openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
    appVersion: () => ipcRenderer.invoke('app-version'),
    // Graphics acceleration ({ on }), and turning it on or off (the app restarts).
    getGraphics: () => ipcRenderer.invoke('get-graphics'),
    setGraphics: (on: boolean) => ipcRenderer.invoke('set-graphics', on),
    // World maps: a library of map images shared by all characters (maps folder beside the characters).
    listMaps: () => ipcRenderer.invoke('list-maps'),
    addMap: () => ipcRenderer.invoke('add-map'),
    renameMap: (id: string, name: string) => ipcRenderer.invoke('rename-map', id, name),
    removeMap: (id: string) => ipcRenderer.invoke('remove-map', id),
    openMapsFolder: () => ipcRenderer.invoke('open-maps-folder'),
    getGazetteer: (id: string) => ipcRenderer.invoke('get-gazetteer', id),
    // The rule databases (src/data, compiled to dist/data):
    getClassesDB: () => ipcRenderer.invoke('get-classes-db'),
    getSpellsDB: () => ipcRenderer.invoke('get-spells-db'),
    getDeitiesDB: () => ipcRenderer.invoke('get-deities-db'),
    getWeaponsDB: () => ipcRenderer.invoke('get-weapons-db')
});