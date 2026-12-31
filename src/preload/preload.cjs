'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Buffer files opened from the OS until the renderer registers its listener.
const pendingOpenFiles = [];
const openFileListeners = new Set();
ipcRenderer.on('app:open-files', (_event, paths) => {
  const list = Array.isArray(paths) ? paths : [];
  if (!list.length) return;
  if (openFileListeners.size) {
    openFileListeners.forEach((callback) => callback(list));
  } else {
    pendingOpenFiles.push(...list);
  }
});

const api = {
  platform: process.platform,

  // Files
  openBookDialog: () => ipcRenderer.invoke('dialog:open-books'),
  readFiles: (paths) => ipcRenderer.invoke('files:read', paths),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch (_) {
      return '';
    }
  },

  // Library
  libraryLoad: () => ipcRenderer.invoke('library:load'),
  addBook: (payload) => ipcRenderer.invoke('library:add', payload),
  updateBook: (id, patch) => ipcRenderer.invoke('library:update', { id, patch }),
  removeBook: (id) => ipcRenderer.invoke('library:remove', id),
  readBook: (id) => ipcRenderer.invoke('library:read', id),
  revealBook: (id) => ipcRenderer.invoke('library:reveal', id),

  // App info
  appInfo: () => ipcRenderer.invoke('app:info'),

  // Window controls
  winMinimize: () => ipcRenderer.invoke('window:minimize'),
  winToggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  winClose: () => ipcRenderer.invoke('window:close'),
  winIsMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizeChange: (callback) => {
    const listener = (_event, value) => callback(Boolean(value));
    ipcRenderer.on('window:maximized', listener);
    return () => ipcRenderer.removeListener('window:maximized', listener);
  },

  // Files opened from the OS (double click / "open with")
  onOpenFiles: (callback) => {
    openFileListeners.add(callback);
    if (pendingOpenFiles.length) {
      const queued = pendingOpenFiles.splice(0);
      setTimeout(() => callback(queued), 0);
    }
    return () => openFileListeners.delete(callback);
  },
};

contextBridge.exposeInMainWorld('api', api);
