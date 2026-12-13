const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('avatar',{
 ask:q=>ipcRenderer.invoke('ask',q),speech:t=>ipcRenderer.invoke('speech',t),
 control:c=>ipcRenderer.send('control',c)
})
