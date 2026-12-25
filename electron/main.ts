import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import {
  forgetVdjEditFile,
  listVdjLibraryEdits,
  lookupVdjTrackMeta,
  rememberVdjEditFile,
  renameVdjEditInCache,
  warmVdjLibraryCache,
} from './vdjDatabase';
import { VideoCacheManager, type CacheQuality } from './videoCache';
import { VdjStemsManager } from './vdjStems';
import { lookupVdjLyrics, syncLyricsToVdjExtraDb } from './vdjLyrics';
import { discoverInstalledVdjVideoFx } from './vdjVideoFx';

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL);

const MIME_MAP: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function getMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_MAP[ext] ?? 'application/octet-stream';
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let splashWindow: BrowserWindow | null = null;
let videoCacheManager: VideoCacheManager | null = null;
let stemsManager: VdjStemsManager | null = null;

function createSplashWindow(): BrowserWindow {
  splashWindow = new BrowserWindow({
    width: 640,
    height: 380,
    frame: false,
    transparent: false,
    resizable: false,
    movable: true,
    center: true,
    alwaysOnTop: true,
    show: true,
    backgroundColor: '#070a12',
    title: 'Remix Soup',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Pin decisively above all other desktop windows during startup (like Adobe Premiere/Photoshop)
  splashWindow.setAlwaysOnTop(true, 'screen-saver');
  splashWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  splashWindow.moveTop();
  splashWindow.focus();

  splashWindow.loadFile(path.join(__dirname, '..', 'assets', 'splash.html'));
  splashWindow.on('closed', () => {
    splashWindow = null;
  });
  return splashWindow;
}

function updateSplashStatus(text: string, pct: number): void {
  if (!splashWindow || splashWindow.isDestroyed()) return;
  const safeText = JSON.stringify(text);
  splashWindow.webContents
    .executeJavaScript(`window.__setSplashStatus && window.__setSplashStatus(${safeText}, ${pct});`)
    .catch(() => {});
}

function createWindow(splashVisibleAt: number): void {
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1120,
    minHeight: 700,
    show: false,
    backgroundColor: '#0c0e14',
    title: 'Remix Soup — VirtualDJ Video Edit Studio',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const revealMain = () => {
    updateSplashStatus('Ready — launching workspace…', 100);
    const elapsed = Date.now() - splashVisibleAt;
    const minDisplayMs = 1800;
    const delay = Math.max(250, minDisplayMs - elapsed);
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.show();
        mainWindow.setFullScreen(true);
        mainWindow.focus();
      }
      if (splashWindow && !splashWindow.isDestroyed()) {
        splashWindow.close();
      }
    }, delay);
  };

  mainWindow.once('ready-to-show', revealMain);
  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreenChanged', true);
  });
  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreenChanged', false);
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerMediaProtocol(): void {
  protocol.handle('media', async (request) => {
    try {
      const url = new URL(request.url);
      const filePath = url.searchParams.get('path');
      if (!filePath || !fs.existsSync(filePath)) {
        return new Response('Media file not found', { status: 404 });
      }

      const stat = fs.statSync(filePath);
      const totalSize = stat.size;
      const mimeType = getMimeType(filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
        if (!match) {
          return new Response('Invalid Range', { status: 416 });
        }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
        if (start >= totalSize || start > end) {
          return new Response('Range Not Satisfiable', {
            status: 416,
            headers: { 'Content-Range': `bytes */${totalSize}` },
          });
        }
        const chunkSize = end - start + 1;
        const stream = fs.createReadStream(filePath, { start, end });
        const webStream = Readable.toWeb(stream) as unknown as ReadableStream;
        return new Response(webStream, {
          status: 206,
          headers: {
            'Content-Type': mimeType,
            'Content-Length': String(chunkSize),
            'Content-Range': `bytes ${start}-${end}/${totalSize}`,
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
          },
        });
      }

      const stream = fs.createReadStream(filePath);
      const webStream = Readable.toWeb(stream) as unknown as ReadableStream;
      return new Response(webStream, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(totalSize),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Media error';
      return new Response(msg, { status: 500 });
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('dialog:openVdjEdit', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Open VirtualDJ Edit File',
      properties: ['openFile'],
      filters: [
        { name: 'VirtualDJ Edit Files', extensions: ['vdjedit'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    rememberVdjEditFile(filePath, content);
    return { filePath, content };
  });

  ipcMain.handle('file:readText', async (_e, filePath: string) => {
    const content = fs.readFileSync(filePath, 'utf8');
    if (filePath.toLowerCase().endsWith('.vdjedit')) {
      rememberVdjEditFile(filePath, content);
    }
    return { filePath, content };
  });

  ipcMain.handle(
    'dialog:pickSaveVdjEditPath',
    async (_e, args: { defaultPath?: string }) => {
      const res = await dialog.showSaveDialog({
        title: 'Save VirtualDJ Edit File',
        defaultPath: args.defaultPath,
        filters: [{ name: 'VirtualDJ Edit Files', extensions: ['vdjedit'] }],
      });
      if (res.canceled || !res.filePath) return null;
      const target = res.filePath.toLowerCase().endsWith('.vdjedit')
        ? res.filePath
        : `${res.filePath}.vdjedit`;
      return { filePath: target };
    }
  );

/**
 * Writes a text file atomically via a same-directory `.tmp` file + fsync + rename.
 * Prevents VirtualDJ's live folder watcher (`analyzeSongsOnView` / `setTagsAuto`) from
 * reading a 0-byte or locked `.vdjedit` during `CreateFileW` and overwriting `<dbi>` with a blank scan!
 */
function writeTextFileAtomic(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  const base = path.basename(targetPath);
  const tmpPath = path.join(dir, `.${base}.${process.pid}.${Date.now()}.tmp`);
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpPath, 'w');
    fs.writeFileSync(fd, content, 'utf8');
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
}

  ipcMain.handle(
    'dialog:saveVdjEdit',
    async (_e, args: { defaultPath?: string; content: string }) => {
      const res = await dialog.showSaveDialog({
        title: 'Save VirtualDJ Edit File',
        defaultPath: args.defaultPath,
        filters: [{ name: 'VirtualDJ Edit Files', extensions: ['vdjedit'] }],
      });
      if (res.canceled || !res.filePath) return null;
      const target = res.filePath.toLowerCase().endsWith('.vdjedit')
        ? res.filePath
        : `${res.filePath}.vdjedit`;
      writeTextFileAtomic(target, args.content);
      rememberVdjEditFile(target, args.content);
      return { filePath: target };
    }
  );

  ipcMain.handle(
    'file:writeText',
    async (_e, args: { filePath: string; content: string }) => {
      writeTextFileAtomic(args.filePath, args.content);
      if (args.filePath.toLowerCase().endsWith('.vdjedit')) {
        rememberVdjEditFile(args.filePath, args.content);
      }
      return { filePath: args.filePath };
    }
  );

  ipcMain.handle('dialog:pickMedia', async (_e, args?: { multi?: boolean; title?: string; kind?: 'all' | 'video' | 'audio' }) => {
    const filters =
      args?.kind === 'video'
        ? [
            { name: 'Video Files', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'] },
            { name: 'All Files', extensions: ['*'] },
          ]
        : args?.kind === 'audio'
          ? [
              { name: 'Audio & Video Tracks', extensions: ['mp3', 'mp4', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'mov', 'mkv'] },
              { name: 'All Files', extensions: ['*'] },
            ]
          : [
              { name: 'Media Files', extensions: ['mp4', 'mp3', 'mov', 'm4v', 'wav', 'flac', 'm4a', 'webm', 'mkv', 'avi'] },
              { name: 'All Files', extensions: ['*'] },
            ];

    const res = await dialog.showOpenDialog({
      title: args?.title ?? 'Select Media File',
      properties: args?.multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters,
    });
    if (res.canceled || res.filePaths.length === 0) return [];

    return res.filePaths.map((fp) => {
      const stat = fs.statSync(fp);
      const ext = path.extname(fp).toLowerCase();
      const isVideo = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi'].includes(ext);
      const meta = lookupVdjTrackMeta(fp);
      return {
        path: fp,
        name: path.basename(fp),
        size: stat.size,
        kind: isVideo ? ('video' as const) : ('audio' as const),
        meta,
      };
    });
  });

  ipcMain.handle('file:stat', async (_e, filePath: string) => {
    try {
      const st = fs.statSync(filePath);
      return { exists: st.isFile(), size: st.size, name: path.basename(filePath) };
    } catch {
      return { exists: false, size: 0, name: path.basename(filePath) };
    }
  });

  ipcMain.handle('vdj:listLibraryEdits', async (_e, forceRefresh?: boolean) => {
    return listVdjLibraryEdits(Boolean(forceRefresh));
  });

  ipcMain.handle('vdj:lookupTrackMeta', async (_e, filePath: string) => {
    return lookupVdjTrackMeta(filePath);
  });

  ipcMain.handle(
    'vdj:lookupLyrics',
    async (_e, args: { filePath?: string; audioSig?: string; editFilePath?: string }) => {
      return lookupVdjLyrics(args ?? {});
    }
  );

  ipcMain.handle(
    'vdj:saveLrcFile',
    async (_e, args: { filePath?: string; defaultPath?: string; content: string }) => {
      const content = args?.content ?? '';
      let targetPath = args?.filePath?.trim() ?? '';
      if (!targetPath) {
        const res = await dialog.showSaveDialog({
          title: 'Save Synced Lyrics (.lrc)',
          defaultPath: args?.defaultPath,
          filters: [
            { name: 'Synced Lyrics (.lrc)', extensions: ['lrc'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        });
        if (res.canceled || !res.filePath) return null;
        targetPath = res.filePath.toLowerCase().endsWith('.lrc')
          ? res.filePath
          : `${res.filePath}.lrc`;
      } else {
        if (!/\.lrc$/i.test(targetPath)) {
          throw new Error('Safety guard: lyrics export can only write .lrc files.');
        }
      }
      writeTextFileAtomic(targetPath, content);
      return { filePath: targetPath };
    }
  );

  ipcMain.handle(
    'vdj:syncLyricsToExtraDb',
    async (
      _e,
      args: {
        filePath?: string;
        editFilePath?: string;
        audioSig?: string;
        existingDbPath?: string;
        vdjWordsText: string;
      }
    ) => {
      return syncLyricsToVdjExtraDb(args);
    }
  );

  ipcMain.handle('vdj:listInstalledVideoFx', async () => {
    return discoverInstalledVdjVideoFx();
  });

  ipcMain.handle('vdj:deleteEditFile', async (_e, filePath: string) => {
    if (!filePath || !/\.vdjedit$/i.test(filePath.trim())) {
      throw new Error('Safety guard: only .vdjedit files can be deleted.');
    }
    const normalized = path.normalize(filePath.trim());
    let trashed = false;
    let existed = false;
    try {
      const st = await fs.promises.stat(normalized);
      existed = st.isFile();
    } catch {
      existed = false;
    }

    if (existed) {
      try {
        await shell.trashItem(normalized);
        trashed = true;
      } catch {
        // Fallback to direct unlink only if OS Recycle Bin is unavailable on this drive
        await fs.promises.unlink(normalized);
        trashed = false;
      }
    }

    forgetVdjEditFile(normalized);
    return { deleted: true, existed, trashed, filePath: normalized };
  });

  ipcMain.handle(
    'vdj:renameEditFile',
    async (_e, args: { filePath: string; newBaseName: string }) => {
      const oldRaw = args?.filePath?.trim() ?? '';
      if (!oldRaw || !/\.vdjedit$/i.test(oldRaw)) {
        throw new Error('Safety guard: only .vdjedit files can be renamed.');
      }
      const oldPath = path.normalize(oldRaw);
      const rawName = (args?.newBaseName ?? '').trim().replace(/\.vdjedit$/i, '');
      if (!rawName) {
        throw new Error('Please enter a non-empty file name.');
      }
      if (/[<>:"/\\|?*\x00-\x1f]/.test(rawName)) {
        throw new Error('File name contains invalid Windows filename characters.');
      }

      const finalFileName = `${rawName}.vdjedit`;
      const newPath = path.join(path.dirname(oldPath), finalFileName);
      if (newPath === oldPath) {
        return { oldPath, newPath, fileName: finalFileName };
      }

      const isCaseOnlyRename = newPath.toLowerCase() === oldPath.toLowerCase();
      if (!isCaseOnlyRename && fs.existsSync(newPath)) {
        throw new Error(`A file named "${finalFileName}" already exists.`);
      }

      await fs.promises.rename(oldPath, newPath);

      // If a companion `.lrc` lyrics file exists alongside the renamed `.vdjedit`, rename it too
      try {
        const oldLrc = oldPath.replace(/\.vdjedit$/i, '.lrc');
        const newLrc = newPath.replace(/\.vdjedit$/i, '.lrc');
        if (oldLrc !== oldPath && fs.existsSync(oldLrc) && !fs.existsSync(newLrc)) {
          await fs.promises.rename(oldLrc, newLrc);
        }
      } catch {
        // Non-fatal if companion .lrc cannot be renamed
      }

      // Keep embedded <dbi FilePath="..." FileSize="..."> in sync with the renamed file
      let updatedContent: string | undefined;
      try {
        const xml = await fs.promises.readFile(newPath, 'utf8');
        if (/<dbi\b/i.test(xml)) {
          const escapedNewPath = newPath
            .replace(/&/g, '&amp;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
          const withPath = xml.replace(/<dbi\b([^>]*)>/i, (_m, attrStr: string) => {
            if (/\bFilePath="[^"]*"/i.test(attrStr)) {
              return `<dbi${attrStr.replace(/\bFilePath="[^"]*"/i, `FilePath="${escapedNewPath}"`)}>`;
            }
            return `<dbi FilePath="${escapedNewPath}"${attrStr}>`;
          });
          const stampSize = (text: string, byteSize: number): string =>
            text.replace(/<dbi\b([^>]*)>/i, (_m, attrStr: string) => {
              if (/\bFileSize="[^"]*"/i.test(attrStr)) {
                return `<dbi${attrStr.replace(/\bFileSize="[^"]*"/i, `FileSize="${byteSize}"`)}>`;
              }
              return `<dbi${attrStr} FileSize="${byteSize}">`;
            });
          const p1 = stampSize(withPath, Buffer.byteLength(withPath, 'utf8'));
          updatedContent = stampSize(p1, Buffer.byteLength(p1, 'utf8'));
          writeTextFileAtomic(newPath, updatedContent);
        } else {
          updatedContent = xml;
        }
      } catch {
        // File rename itself succeeded; ignore optional XML path sync error
      }

      renameVdjEditInCache(oldPath, newPath, updatedContent);
      return { oldPath, newPath, fileName: finalFileName };
    }
  );

  ipcMain.handle('cache:getSummary', async () => {
    return videoCacheManager?.getSummary() ?? null;
  });

  ipcMain.handle('cache:inspect', async (_e, sourcePaths: string[]) => {
    return videoCacheManager?.inspectSources(sourcePaths) ?? null;
  });

  ipcMain.handle('cache:request', async (_e, sourcePaths: string[]) => {
    return videoCacheManager?.requestCache(sourcePaths) ?? null;
  });

  ipcMain.handle('cache:setQuality', async (_e, quality: CacheQuality) => {
    return videoCacheManager?.setQuality(quality) ?? null;
  });

  ipcMain.handle('cache:cancel', async () => {
    return videoCacheManager?.cancelQueue() ?? null;
  });

  ipcMain.handle('cache:clear', async () => {
    return videoCacheManager?.clearCache() ?? null;
  });

  ipcMain.handle('stems:getAll', async () => {
    return stemsManager?.getAllEntries() ?? {};
  });

  ipcMain.handle('stems:prepare', async (_e, sourcePaths: string[]) => {
    if (!stemsManager) return {};
    for (const p of sourcePaths) {
      if (p) {
        void stemsManager.prepareStemsForSource(p);
      }
    }
    return stemsManager.getAllEntries();
  });

  ipcMain.handle('stems:pickAndLink', async (_e, sourcePath: string) => {
    if (!stemsManager || !sourcePath) return null;
    const res = await dialog.showOpenDialog({
      title: 'Select VirtualDJ .vdjstems File',
      properties: ['openFile'],
      filters: [
        { name: 'VirtualDJ Stems Files', extensions: ['vdjstems'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return stemsManager.prepareStemsForSource(sourcePath, res.filePaths[0]);
  });

  ipcMain.handle('window:getFullscreen', () => Boolean(mainWindow?.isFullScreen()));

  ipcMain.handle('window:toggleFullscreen', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });

  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });
}

app.whenReady().then(() => {
  const splash = createSplashWindow();

  const startBootSequence = () => {
    const splashVisibleAt = Date.now();
    splash.show();
    splash.moveTop();
    updateSplashStatus('Initializing media streaming engine…', 22);

    setTimeout(() => {
      registerMediaProtocol();
      updateSplashStatus('Detecting FFmpeg proxy & VirtualDJ stems engines…', 48);

      setTimeout(() => {
        videoCacheManager = new VideoCacheManager((summary) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('cache:updated', summary);
          }
        });
        stemsManager = new VdjStemsManager((entries) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('stems:updated', entries);
          }
        });
        registerIpcHandlers();
        updateSplashStatus('Warming VirtualDJ library cache…', 72);
        warmVdjLibraryCache();

        setTimeout(() => {
          updateSplashStatus('Loading Remix Soup studio workspace…', 90);
          createWindow(splashVisibleAt);
        }, 120);
      }, 120);
    }, 100);
  };

  // Only start heavy subsystem init AFTER splash.html has actually painted on screen!
  splash.webContents.once('did-finish-load', startBootSequence);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(Date.now());
    }
  });
});

app.on('before-quit', () => {
  videoCacheManager?.cancelQueue();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
