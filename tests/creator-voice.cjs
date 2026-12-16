// Run with Electron after setup. Use only a synthetic Windows voice, even
// for the microphone path. Exercise the real preload, model and preview.
const {app,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {samplesFromWave,wave}=require('../player/voice')
const cache=path.join(__dirname,'../.cache')
const dir=fs.mkdtempSync(path.join(cache,'test-audio-'))
app.setPath('userData',dir)
const speak=(args,input)=>execFileSync(path.join(cache,'Speech.exe'),args,{input,windowsHide:true,maxBuffer:4000000})
const voice=speak([]).toString().trim().split(/\r?\n/).at(-1)
assert.ok(voice,'Install a Windows desktop speech voice before running this test')
const audio=wave(samplesFromWave(speak([voice],'This is a local recording test. It uses a synthetic voice to check audio capture, playback, and the desktop avatar.')))
const fixture=path.join(dir,'sample.wav')
fs.writeFileSync(fixture,audio)
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-file-for-fake-audio-capture',fixture)
const exportsSeen=[]
const handle=ipcMain.handle.bind(ipcMain)
ipcMain.handle=(key,handler)=>handle(key,key==='generate'?(_,data)=>{
 exportsSeen.push(data.voiceProfile)
 return 'test.exe'
}:handler)
setTimeout(()=>{console.error('Voice test timed out');app.exit(1)},60000).unref()
async function checkUI(base64){
 const $=s=>document.querySelector(s)
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const check=(ok,step)=>{
  if(!ok)throw Error([step,$('#voiceStatus').textContent,$('#status').textContent].join(' '))
 }
 for(let i=0;i<100&&!$('#voice').value;i++)await wait(50)
 check($('#voice').value&&!$('#listen').disabled,'Built-in voice')
 $('input[value=content]').click()
 $('#notes').value='The library is open on weekdays.'
 $('#notes').dispatchEvent(new Event('input'))
 await $('#generate').onclick()
 $('input[value=upload]').click()
 check($('#listen').disabled,'Missing sample')
 const sample=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
 await $('#voiceFile').onchange({target:{files:[new File([sample],'sample.wav',{type:'audio/wav'})]}})
 check(!$('#listen').disabled,'Upload')
 await $('#listen').onclick()
 check(!$('#status').classList.contains('error'),'Preview')
 await $('#generate').onclick()
 $('input[value=record]').click()
 check($('#listen').disabled,'Changed modes')
 await $('#recordVoice').onclick()
 check(!$('#voiceLevel').hidden&&$('#mic').disabled,'Exclusive capture')
 await wait(5500)
 await $('#recordVoice').onclick()
 check(!$('#listen').disabled&&!$('#mic').disabled,'Recording')
 await $('#generate').onclick()
 await $('#recordVoice').onclick()
 $('#cancelVoice').click()
 check($('#voiceLevel').hidden&&$('#listen').disabled&&!$('#mic').disabled,'Cancel')
 $('input[value=builtin]').click()
 await $('#generate').onclick()
}
app.on('browser-window-created',(_,win)=>{
 win.setSkipTaskbar(true);win.setOpacity(0);win.setIgnoreMouseEvents(true)
 win.show=()=>win.showInactive()
 const wc=win.webContents
 wc.setAudioMuted(true);wc.setBackgroundThrottling(false)
 wc.session.enableNetworkEmulation({offline:true})
 wc.once('did-finish-load',async()=>{
  try{
   await wc.executeJavaScript('('+checkUI+')('+JSON.stringify(audio.toString('base64'))+')',true)
   assert.deepEqual(exportsSeen.map(p=>p?.embedding.length??0),[0,256,256,0])
   console.log('Offline voice selection, preview, recording, cancellation and export payloads passed.')
   win.close()
  }catch(e){console.error(e);app.exit(1)}
 })
})
require('../creator/main')
