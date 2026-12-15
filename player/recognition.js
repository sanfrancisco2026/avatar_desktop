const {execFile}=require('node:child_process')
const path=require('node:path')
const {pathToFileURL}=require('node:url')

function validRecording(wav){
 if(!(wav instanceof Uint8Array)||wav.length<44+3200||wav.length>44+32000*31)return false
 const b=Buffer.from(wav.buffer,wav.byteOffset,wav.byteLength)
 return b.toString('ascii',0,4)==='RIFF'&&b.readUInt32LE(4)===b.length-8&&
  b.toString('ascii',8,16)==='WAVEfmt '&&b.readUInt32LE(16)===16&&
  b.readUInt16LE(20)===1&&b.readUInt16LE(22)===1&&b.readUInt32LE(24)===16000&&
  b.readUInt32LE(28)===32000&&b.readUInt16LE(32)===2&&b.readUInt16LE(34)===16&&
  b.toString('ascii',36,40)==='data'&&b.readUInt32LE(40)===b.length-44&&b.length%2===0
}

// Read one short PCM clip from stdin and return plain text on stdout. Neither
// the microphone recording nor the transcript needs a file on the user's PC.
function transcribe(root,wav,language,signal){
 if(!validRecording(wav))return Promise.reject(Error('Invalid recording'))
 const lang=/^[a-z]{2}$/.test(language)?language:'en'
 const steps=Math.min(1500,Math.max(512,Math.ceil(wav.length/640)+256))
 const cwd=path.join(root,'stt')
 const args=['-m',path.join(root,'ggml-base-q5_1.bin'),'-f','-','-otxt','-of','-',
  '-nt','-np','-l',lang,'-bs','1','-bo','1','-t','4','-ac',String(steps)]
 return new Promise((resolve,reject)=>{
  const child=execFile(path.join(cwd,'whisper-cli.exe'),args,
   {cwd,windowsHide:true,timeout:45000,maxBuffer:256*1024,signal},(err,out)=>{
    if(err)return reject(Error('Local speech recognition failed'))
    resolve(out.replace(/[\[(][^\])]*[\])]/g,' ').replace(/\s+/g,' ').trim())
   })
  child.stdin.on('error',()=>{}) // execFile reports early exits to the callback
  child.stdin.end(wav)
 })
}

function installMic(win,page,root){
 const {ipcMain}=require('electron')
 const contents=win.webContents,url=pathToFileURL(page).href
 const trusted=wc=>wc===contents&&!wc.isDestroyed()&&wc.getURL()===url
 const fromPage=e=>trusted(e.sender)&&e.senderFrame===contents.mainFrame
 const session=contents.session
 session.setPermissionCheckHandler((wc,permission,origin,details)=>
  trusted(wc)&&permission==='media'&&details.mediaType==='audio')
 session.setPermissionRequestHandler((wc,permission,callback,details)=>{
  callback(trusted(wc)&&permission==='media'&&details.isMainFrame!==false&&
   details.mediaTypes?.length===1&&details.mediaTypes[0]==='audio')
 })
 let current
 function cancel(){current?.abort();current=null}
 ipcMain.on('cancel-mic',e=>{if(fromPage(e))cancel()})
 ipcMain.handle('transcribe',async(e,wav,lang)=>{
  if(!fromPage(e)||current)throw Error('Voice input unavailable')
  const task=current=new AbortController()
  try{return await transcribe(root,wav,lang,task.signal)}
  finally{if(task===current)current=null}
 })
 win.on('minimize',cancel)
 contents.on('did-start-loading',cancel)
 contents.on('render-process-gone',cancel)
 win.on('closed',cancel)
}
module.exports={installMic,validRecording,transcribe}
