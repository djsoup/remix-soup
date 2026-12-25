import { contextBridge, ipcRenderer } from 'electron';

export interface PickedMediaResult {
  path: string;
  name: string;
  size: number;
  kind: 'video' | 'audio';
  meta: any | null;
}

const vdjApi = {
  openVdjEditDialog: (): Promise<{ filePath: string; content: string } | null> =>
    ipcRenderer.invoke('dialog:openVdjEdit'),

  readTextFile: (filePath: string): Promise<{ filePath: string; content: string }> =>
    ipcRenderer.invoke('file:readText', filePath),

  pickSaveVdjEditPath: (args: {
    defaultPath?: string;
  }): Promise<{ filePath: string } | null> =>
    ipcRenderer.invoke('dialog:pickSaveVdjEditPath', args),

  saveVdjEditDialog: (args: {
    defaultPath?: string;
    content: string;
  }): Promise<{ filePath: string } | null> => ipcRenderer.invoke('dialog:saveVdjEdit', args),

  writeTextFile: (args: {
    filePath: string;
    content: string;
  }): Promise<{ filePath: string }> => ipcRenderer.invoke('file:writeText', args),

  pickMedia: (args?: {
    multi?: boolean;
    title?: string;
    kind?: 'all' | 'video' | 'audio';
  }): Promise<PickedMediaResult[]> => ipcRenderer.invoke('dialog:pickMedia', args),

  statFile: (
    filePath: string
  ): Promise<{ exists: boolean; size: number; name: string }> =>
    ipcRenderer.invoke('file:stat', filePath),

  listVdjLibraryEdits: (forceRefresh?: boolean): Promise<any[]> =>
    ipcRenderer.invoke('vdj:listLibraryEdits', Boolean(forceRefresh)),

  deleteVdjEditFile: (
    filePath: string
  ): Promise<{ deleted: boolean; existed: boolean; trashed: boolean; filePath: string }> =>
    ipcRenderer.invoke('vdj:deleteEditFile', filePath),

  renameVdjEditFile: (args: {
    filePath: string;
    newBaseName: string;
  }): Promise<{ oldPath: string; newPath: string; fileName: string }> =>
    ipcRenderer.invoke('vdj:renameEditFile', args),

  lookupVdjTrackMeta: (filePath: string): Promise<any | null> =>
    ipcRenderer.invoke('vdj:lookupTrackMeta', filePath),

  lookupVdjLyrics: (args: {
    filePath?: string;
    audioSig?: string;
    editFilePath?: string;
  }): Promise<{
    source: 'vdj-extra-db' | 'lrc-file' | 'edited';
    rawText: string;
    audioSig?: string;
    dbPath?: string;
    pendingSync?: boolean;
  } | null> => ipcRenderer.invoke('vdj:lookupLyrics', args),

  saveLrcFile: (args: {
    filePath?: string;
    defaultPath?: string;
    content: string;
  }): Promise<{ filePath: string } | null> => ipcRenderer.invoke('vdj:saveLrcFile', args),

  syncLyricsToVdj: (args: {
    filePath?: string;
    editFilePath?: string;
    audioSig?: string;
    existingDbPath?: string;
    vdjWordsText: string;
  }): Promise<{
    ok: boolean;
    reason?: 'vdj-running' | 'no-audiosig' | 'no-db' | 'db-busy' | 'empty' | 'error';
    message: string;
    extraDbPath?: string;
    backupPath?: string;
    audioSig?: string;
    wordCount?: number;
    removedSidecarLrcCount?: number;
  }> => ipcRenderer.invoke('vdj:syncLyricsToExtraDb', args),

  listInstalledVideoFx: (): Promise<any[]> =>
    ipcRenderer.invoke('vdj:listInstalledVideoFx'),

  toMediaUrl: (filePath: string): string =>
    `media://local/?path=${encodeURIComponent(filePath)}`,

  getCacheSummary: (): Promise<any | null> => ipcRenderer.invoke('cache:getSummary'),

  inspectCacheSources: (sourcePaths: string[]): Promise<any | null> =>
    ipcRenderer.invoke('cache:inspect', sourcePaths),

  requestVideoCache: (sourcePaths: string[]): Promise<any | null> =>
    ipcRenderer.invoke('cache:request', sourcePaths),

  setCacheQuality: (quality: '540p' | '720p' | '1080p'): Promise<any | null> =>
    ipcRenderer.invoke('cache:setQuality', quality),

  cancelVideoCache: (): Promise<any | null> => ipcRenderer.invoke('cache:cancel'),

  clearVideoCache: (): Promise<any | null> => ipcRenderer.invoke('cache:clear'),

  onCacheUpdated: (callback: (summary: any) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, summary: any) => {
      callback(summary);
    };
    ipcRenderer.on('cache:updated', listener);
    return () => ipcRenderer.removeListener('cache:updated', listener);
  },

  getAllStems: (): Promise<Record<string, any>> => ipcRenderer.invoke('stems:getAll'),

  prepareStems: (sourcePaths: string[]): Promise<Record<string, any>> =>
    ipcRenderer.invoke('stems:prepare', sourcePaths),

  pickAndLinkStems: (sourcePath: string): Promise<any | null> =>
    ipcRenderer.invoke('stems:pickAndLink', sourcePath),

  onStemsUpdated: (callback: (entries: Record<string, any>) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, entries: Record<string, any>) => {
      callback(entries);
    };
    ipcRenderer.on('stems:updated', listener);
    return () => ipcRenderer.removeListener('stems:updated', listener);
  },

  getFullscreen: (): Promise<boolean> => ipcRenderer.invoke('window:getFullscreen'),

  toggleFullscreen: (): Promise<boolean> => ipcRenderer.invoke('window:toggleFullscreen'),

  minimizeWindow: (): Promise<void> => ipcRenderer.invoke('window:minimize'),

  closeWindow: (): Promise<void> => ipcRenderer.invoke('window:close'),

  onFullscreenChanged: (callback: (isFs: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, isFs: boolean) => {
      callback(Boolean(isFs));
    };
    ipcRenderer.on('window:fullscreenChanged', listener);
    return () => ipcRenderer.removeListener('window:fullscreenChanged', listener);
  },
};

contextBridge.exposeInMainWorld('vdjApi', vdjApi);
