'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('museDisplay', {
  getStatus: () => ipcRenderer.invoke('status:get'),
  approvalUrl: () => ipcRenderer.invoke('approval:url'),
  chatUrl: () => ipcRenderer.invoke('chat:url'),
  notifyApproval: (payload) => ipcRenderer.invoke('approval:notify', payload),
  setApprovalPending: (pending) => ipcRenderer.invoke('approval:pending', pending),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChanged: (cb) => ipcRenderer.on('window:maximized-changed', (_event, maximized) => cb(maximized)),
  close: () => ipcRenderer.invoke('window:close'),
  toggleAlwaysOnTop: () => ipcRenderer.invoke('window:toggle-always-on-top'),
  isAlwaysOnTop: () => ipcRenderer.invoke('window:always-on-top'),
  openApprovalInBrowser: () => ipcRenderer.invoke('shell:open-approval'),
  openChatInBrowser: () => ipcRenderer.invoke('shell:open-chat'),
  onChatZoomKey: (cb) => ipcRenderer.on('chat:zoom-key', (_event, action) => cb(action)),
});
