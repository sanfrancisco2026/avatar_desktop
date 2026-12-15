const test=require('node:test')
const assert=require('node:assert/strict')
const {questionWav}=require('../player/ui/mic')
const {validRecording,transcribe}=require('../player/recognition')
const fs=require('node:fs'),path=require('node:path')

test('local recognizer only accepts a short 16 kHz mono PCM recording',async()=>{
 const wav=questionWav([new Float32Array(24000).fill(.5),new Float32Array(24000).fill(-.5)],48000)
 assert.ok(validRecording(wav))
 const bytes=Buffer.from(wav)
 assert.equal(bytes.length,32044)
 assert.ok(bytes.readInt16LE(44)>0)
 assert.ok(bytes.readInt16LE(16044)<0)
 assert.equal(validRecording(wav.subarray(1)),false)
 assert.equal(validRecording(questionWav([new Float32Array(32*16000)],16000)),false)
 for(const field of [0,4,8,16,20,22,24,28,32,34,36,40]){
  const bad=bytes.slice().map((value,i)=>i===field?value^1:value)
  assert.equal(validRecording(bad),false)
 }
 await assert.rejects(transcribe('.',new Uint8Array(8),'en'),/Invalid/)
})

test('only microphone requests from the loaded local app are granted',()=>{
 const vm=require('node:vm')
 const {EventEmitter}=require('node:events')
 const ipcMain=new EventEmitter()
 ipcMain.handle=()=>{}
 const testModule={exports:{}}
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../player/recognition.js'),'utf8'),{
  module:testModule, require:id=>id==='electron'?{ipcMain}:require(id)
 })
 let grant,check
 const page=path.resolve('player/ui/index.html')
 const win=new EventEmitter(),wc=win.webContents=new EventEmitter()
 wc.getURL=()=>require('node:url').pathToFileURL(page).href
 wc.isDestroyed=()=>false
 wc.session={setPermissionRequestHandler:fn=>{grant=fn},setPermissionCheckHandler:fn=>{check=fn}}
 testModule.exports.installMic(win,page,'.')
 const allowed=(types,main=true,permission='media')=>{
  let ok
  grant(wc,permission,value=>{ok=value},{mediaTypes:types,isMainFrame:main})
  return ok
 }
 assert.equal(allowed(['audio']),true)
 assert.equal(allowed(['audio'],false),false)
 assert.equal(allowed(['video']),false)
 assert.equal(allowed(['audio','video']),false)
 assert.equal(allowed(['audio'],true,'geolocation'),false)
 assert.equal(check(wc,'media','file://',{mediaType:'video'}),false)
 wc.getURL=()=>'https://example.org/'
 assert.equal(allowed(['audio']),false)
})
