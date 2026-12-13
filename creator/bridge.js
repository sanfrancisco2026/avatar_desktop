const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('creator',{
 voices:()=>ipcRenderer.invoke('voices'),
 preview:voice=>ipcRenderer.invoke('preview',voice),
 generate:data=>ipcRenderer.invoke('generate',data),
 reveal:()=>ipcRenderer.invoke('reveal'),
 progress:fn=>ipcRenderer.on('progress',(_,msg)=>fn(msg))
})
