const {app,BrowserWindow,ipcMain,dialog,Menu,shell}=require('electron')
const path=require('node:path'),{execFile,execFileSync}=require('node:child_process')
const {build}=require('./build')
const custom=require('../player/voice')
const speech=path.resolve(__dirname,'../.cache/Speech.exe')
app.whenReady().then(()=>{
 Menu.setApplicationMenu(null)
 const win=new BrowserWindow({width:1030,height:790,minWidth:810,minHeight:660,backgroundColor:'#f6f5ef',icon:path.resolve(__dirname,'../app.ico'),webPreferences:{preload:path.join(__dirname,'bridge.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}))
 win.webContents.on('will-navigate',e=>e.preventDefault())
 require('../player/recognition').installMic(win,path.join(__dirname,'index.html'),path.join(__dirname,'../.cache'))
 const voices=execFileSync(speech,[],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/).filter(Boolean)
 ipcMain.handle('voices',()=>voices)
 ipcMain.handle('rank',(_,query,passages,check)=>require('../player/rerank').rank(query,passages,check))
 ipcMain.handle('prepare-voice',async(e,pcm)=>{
  if(e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('Voice setup unavailable.')
  return custom.prepareVoice(pcm)
 })
 ipcMain.handle('preview',(_,voice,personal)=>new Promise((resolve,reject)=>{
  if(!voices.includes(voice))return reject(Error('Unknown voice'))
  const profile=custom.profile(personal)
  const text='Hello! I am your desktop avatar. What would you like to know?'
  const child=execFile(speech,[voice,'--timed'],{encoding:'buffer',windowsHide:true,timeout:15000,maxBuffer:4000000},(err,audio,metadata)=>{
   if(err)return reject(err)
   let timing=null
   if(metadata.length)try{timing=JSON.parse(metadata.toString('utf8'))}catch{}
   if(!profile)return resolve({audio,timing,text})
   custom.convert(audio,profile).then(audio=>resolve({audio,timing,text}),reject)
  })
  child.stdin.on('error',()=>{})
  child.stdin.end(text)
 }))
 let busy=false,saved
 let importer
 ipcMain.handle('website',async(_,url,limit)=>{
  if(busy||importer)throw Error('Another operation is running.')
  importer=new AbortController()
  try{
   return await require('./import-site')(url,limit,importer.signal,msg=>win.webContents.send('progress',msg))
  }finally{importer=null}
 })
 ipcMain.on('cancel-website',()=>importer?.abort())
 win.on('closed',()=>importer?.abort())
 win.on('close',e=>{if(busy)e.preventDefault()})
 ipcMain.handle('reveal',()=>{if(saved)shell.showItemInFolder(saved)})
 ipcMain.handle('generate',async(_,data)=>{
  if(busy||!voices.includes(data.voice))throw Error('Choose an installed voice.')
  busy=true
  try{
   const result=await dialog.showSaveDialog(win,{title:'Save your desktop avatar',defaultPath:path.join(app.getPath('downloads'),'Desktop Avatar.exe'),filters:[{name:'Windows app',extensions:['exe']}]})
   if(result.canceled)return null
   await build(data,result.filePath,msg=>win.webContents.send('progress',msg))
   saved=result.filePath
   return saved
  }finally{busy=false}
 })
 win.loadFile(path.join(__dirname,'index.html'))
})
app.on('window-all-closed',()=>app.quit())
