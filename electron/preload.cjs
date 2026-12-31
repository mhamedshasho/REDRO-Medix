const { contextBridge, ipcRenderer } = require('electron')

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args)

contextBridge.exposeInMainWorld('medixDB', {
  authStatus: () => invoke('auth:status'),
  authSetup: credentials => invoke('auth:setup', credentials),
  authLogin: credentials => invoke('auth:login', credentials),
  authLogout: () => invoke('auth:logout'),
  authChangePassword: credentials => invoke('auth:change-password', credentials),
  teamList: () => invoke('team:list'),
  teamCreate: input => invoke('team:create', input),
  teamSetActive: (id, active) => invoke('team:set-active', id, active),
  teamSyncRole: id => invoke('team:sync-role', id),
  storageGetAll: () => invoke('storage:get-all'),
  storageSetMany: entries => invoke('storage:set-many', entries),
  storageReplaceAll: entries => invoke('storage:replace-all', entries),
  storageRemove: key => invoke('storage:remove', key),
  storageClear: () => invoke('storage:clear'),
  count: table => invoke('db:count', table),
  all: (table, order, direction) => invoke('db:all', table, order, direction),
  add: (table, record) => invoke('db:add', table, record),
  bulkAdd: (table, records) => invoke('db:bulk-add', table, records),
  clear: table => invoke('db:clear', table),
  replaceAll: payload => invoke('db:replace-all', payload),
  exportAll: () => invoke('db:export-all'),
  audit: limit => invoke('db:audit', limit)
})
