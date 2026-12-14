const {app,BrowserWindow,screen,ipcMain,Menu}=require('electron')
const path=require('path'),{execFile}=require('child_process'),answer=require('./answer')
const profile=require('./profile.json')
app.setPath('userData',path.join(app.getPath('appData'),'DesktopAvatar-'+profile.id))
let win,voice
if(!app.requestSingleInstanceLock())app.quit()
app.on('second-instance',()=>{win?.restore();win?.focus()})
app.whenReady().then(async()=>{
 const a=screen.getPrimaryDisplay().workArea
 const width=Math.min(368,a.width),height=Math.min(620,a.height)
 Menu.setApplicationMenu(null)
 win=new BrowserWindow({width,height,x:a.x+a.width-width-12,y:a.y+a.height-height-8,
  frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,alwaysOnTop:true,
  resizable:false,maximizable:false,fullscreenable:false,show:false,
  webPreferences:{preload:path.join(__dirname,'bridge.js'),contextIsolation:true,nodeIntegration:false,sandbox:true,devTools:false}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 win.webContents.session.setPermissionRequestHandler((_,__,cb)=>cb(false))
 ipcMain.on('control',(_,cmd)=>{
  if(cmd==='close')win.close()
  if(cmd==='minimize')win.minimize()
  if(cmd==='stop')voice?.kill()
  if(cmd==='pass')win.setIgnoreMouseEvents(true,{forward:true})
  if(cmd==='catch')win.setIgnoreMouseEvents(false)
 })
 ipcMain.handle('ask',(_,q)=>answer(String(q).slice(0,400)))
 ipcMain.handle('speech',(_,text)=>new Promise(resolve=>{
  if(typeof text!=='string'||text.length>600)return resolve(null)
  voice?.kill()
  const exe=path.join(app.isPackaged?process.resourcesPath:path.join(__dirname,'../.cache'),'Speech.exe')
  const task=voice=execFile(exe,[profile.voice,'--timed'],{windowsHide:true,encoding:'buffer',timeout:18000,maxBuffer:16000000},(err,data,metadata)=>{
   if(voice===task)voice=null
   let timing=null
   try{if(metadata.length)timing=JSON.parse(metadata.toString('utf8'))}catch{}
   resolve(err?null:{audio:data,timing})
  })
  task.stdin.on('error',()=>{});task.stdin.end(text)
 }))
 win.on('closed',()=>{voice?.kill();win=null})
 await win.loadFile(path.join(__dirname,'ui/index.html'))
 win.show()
})
app.on('window-all-closed',()=>app.quit())
