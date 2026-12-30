const { contextBridge, ipcRenderer } = require('electron')

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args)

contextBridge.exposeInMainWorld('medixDB', {
  count: table => invoke('db:count', table),
  all: (table, order, direction) => invoke('db:all', table, order, direction),
  add: (table, record) => invoke('db:add', table, record),
  bulkAdd: (table, records) => invoke('db:bulk-add', table, records),
  clear: table => invoke('db:clear', table),
  replaceAll: payload => invoke('db:replace-all', payload),
  exportAll: () => invoke('db:export-all')
})
