const {app,BrowserWindow,screen,ipcMain,Menu}=require('electron')
const path=require('path'),{spawn}=require('child_process')
const profile=require('./profile.json')
const custom=profile.voiceProfile?require('./voice'):null
app.setPath('userData',path.join(app.getPath('appData'),'DesktopAvatar-'+profile.id))
let win,voice,pending,queued,turn=0
// Keep one local engine per avatar. An interrupted synthesis can finish silently
// while the newest question is looked up. Never queue a backlog of old answers.
function cancelSpeech(){
 turn++
 queued?.resolve(null);queued=null
 if(pending){pending.resolve(null);pending.cancelled=true}
}
function closeVoice(child){
 if(!child||voice!==child)return
 voice=null
 clearTimeout(pending?.timer)
 cancelSpeech();pending=null
 child.kill()
}
function openVoice(){
 const exe=path.join(app.isPackaged?process.resourcesPath:path.join(__dirname,'../.cache'),'Speech.exe')
 const child=voice=spawn(exe,[profile.voice,'--server'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
 const close=()=>closeVoice(child)
 child.on('error',close).on('exit',close)
 child.stdin.on('error',close)
 child.stdout.on('error',close).on('readable',()=>{
  if(voice!==child||!pending)return
  // read(size) waits for a complete frame across arbitrary pipe boundaries.
  if(!pending.header){
   const header=child.stdout.read(8)
   if(!header)return
   const size=header.readUInt32LE(0),extra=header.readUInt32LE(4)
   if(size<44||size>16000000||extra>2000000)return close()
   pending.header={size,extra}
  }
  const {size,extra}=pending.header
  const frame=child.stdout.read(size+extra)
  if(!frame)return
  clearTimeout(pending.timer)
  if(!pending.cancelled){
   let timing=null
   try{if(extra)timing=JSON.parse(frame.toString('utf8',size))}catch{}
   pending.resolve({audio:frame.subarray(0,size),timing})
  }
  pending=null
  pumpSpeech()
 })
}
function pumpSpeech(){
 if(pending||!queued)return
 if(!voice)openVoice()
 const child=voice
 pending=queued;queued=null
 pending.timer=setTimeout(()=>closeVoice(child),18000)
 child.stdin.write(Buffer.from(pending.text,'utf8').toString('base64')+'\n')
}
if(!app.requestSingleInstanceLock())app.quit()
app.on('second-instance',()=>{win?.restore();win?.focus()})
app.whenReady().then(async()=>{
 openVoice()
 const a=screen.getPrimaryDisplay().workArea
 const width=Math.min(368,a.width),height=Math.min(620,a.height)
 Menu.setApplicationMenu(null)
 win=new BrowserWindow({width,height,x:a.x+a.width-width-12,y:a.y+a.height-height-8,
  frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,alwaysOnTop:true,
  resizable:false,maximizable:false,fullscreenable:false,show:false,
  webPreferences:{preload:path.join(__dirname,'bridge.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,devTools:false,
   additionalArguments:custom?['--avatar-custom-voice']:[]}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 require('./recognition').installMic(win,path.join(__dirname,'ui/index.html'),
  app.isPackaged?process.resourcesPath:path.join(__dirname,'../.cache'))
 ipcMain.on('control',(_,cmd)=>{
  if(cmd==='close')win.close()
  if(cmd==='minimize')win.minimize()
  if(cmd==='stop')cancelSpeech()
  if(cmd==='pass')win.setIgnoreMouseEvents(true,{forward:true})
  if(cmd==='catch')win.setIgnoreMouseEvents(false)
 })
 win.on('closed',()=>{closeVoice(voice);win=null})
 const loaded=win.loadFile(path.join(__dirname,'ui/index.html'))
 const answer=require('./answer')
 answer.warm()
 const {rank}=require('./rerank')
 ipcMain.handle('ask',(_,q)=>answer(String(q).slice(0,400),rank))
 ipcMain.handle('speech',async(_,text)=>{
  if(typeof text!=='string'||!text.trim()||text.length>600)return null
  cancelSpeech()
  const id=turn
  const segment=await new Promise(resolve=>{
   queued={text,resolve}
   pumpSpeech()
  })
  if(!segment||id!==turn)return null
  if(!custom)return segment
  const audio=await custom.convert(segment.audio,profile.voiceProfile,()=>id!==turn)
  return audio&&id===turn?{audio,timing:segment.timing}:null
 })
 await loaded
 win.show()
})
app.on('window-all-closed',()=>app.quit())
