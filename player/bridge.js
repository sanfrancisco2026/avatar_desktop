const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('avatar',{
 personalVoice:process.argv.includes('--avatar-custom-voice'),
 transcribe:(wav,lang)=>ipcRenderer.invoke('transcribe',wav,lang),
 cancelMic:()=>ipcRenderer.send('cancel-mic'),
 ask:q=>ipcRenderer.invoke('ask',q),speech:t=>ipcRenderer.invoke('speech',t),
 control:c=>ipcRenderer.send('control',c)
})
