const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('creator',{
 transcribe:(wav,lang)=>ipcRenderer.invoke('transcribe',wav,lang),
 cancelMic:()=>ipcRenderer.send('cancel-mic'),
 voices:()=>ipcRenderer.invoke('voices'),
 rank:(query,passages,check)=>ipcRenderer.invoke('rank',query,passages,check),
 website:(url,limit)=>ipcRenderer.invoke('website',url,limit),
 cancelWebsite:()=>ipcRenderer.send('cancel-website'),
 prepareVoice:pcm=>ipcRenderer.invoke('prepare-voice',pcm),
 preview:(voice,profile)=>ipcRenderer.invoke('preview',voice,profile),
 generate:data=>ipcRenderer.invoke('generate',data),
 reveal:()=>ipcRenderer.invoke('reveal'),
 progress:fn=>ipcRenderer.on('progress',(_,msg)=>fn(msg))
})
