const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os')
const {randomUUID}=require('node:crypto')
const exec=require('node:util').promisify(require('node:child_process').execFile)
const root=path.resolve(__dirname,'..')
const files=['package.json','main.js','bridge.js','answer.js','rerank.js','recognition.js','ui/mic.js','ui/index.html','ui/style.css','ui/chat.js','ui/dsp.js','ui/viseme.js','ui/rig.js','ui/raster.js','ui/render.js','ui/motion.js']
// Native modules and the local model must be real files outside the ASAR.
async function copyRanking(resources,personal){
 const ranking=path.join(resources,'ranking')
 await fs.mkdir(ranking,{recursive:true})
 for(const f of ['reranker.onnx','qa.onnx','reranker-vocab.txt','MiniLM-LICENSE.txt','ORT-LICENSE.txt','ORT-ThirdPartyNotices.txt']){
  await fs.copyFile(path.join(root,'.cache',f),path.join(ranking,f))
 }
 await fs.copyFile(path.join(root,'MODEL-NOTICES.txt'),path.join(ranking,'MODEL-NOTICES.txt'))
 if(personal){
  for(const f of ['openvoice-ref_encoder.onnx','openvoice-converter.onnx','OpenVoice-LICENSE.txt']){
   await fs.copyFile(path.join(root,'.cache',f),path.join(ranking,f))
  }
 }
 for(const file of ['onnxruntime-node/package.json','onnxruntime-node/dist','onnxruntime-node/bin/napi-v6/win32/x64',
                    'onnxruntime-common/package.json','onnxruntime-common/dist/cjs']){
  const f=path.join('node_modules',file)
  await fs.cp(path.join(root,f),path.join(ranking,f),{recursive:true})
 }
}
async function build({portrait,voice,book,voiceProfile},destination,progress=()=>{}){
 const personal=require('../player/voice').profile(voiceProfile)
 if(!book?.length||!book.every(c=>typeof c.t==='string'&&c.t.trim()&&typeof c.loc==='string'))throw Error('Import a website, upload a document or paste readable text.')
 if(!portrait?.pts?.chin||!portrait.png||!Number.isFinite(portrait.h))throw Error('Choose a portrait first.')
 if(path.extname(destination).toLowerCase()!=='.exe')throw Error('Choose an .exe filename.')
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'avatar-'))
 const previous=process.noAsar
 // Electron must treat the distribution archives as regular files while packaging.
 process.noAsar=true
 const stage=path.join(dir,'app'),dist=path.join(dir,'release'),resources=path.join(dist,'resources')
 try{
  progress('Preparing the player…')
  await fs.mkdir(path.join(stage,'ui'),{recursive:true})
  for(const f of files)await fs.copyFile(path.join(root,'player',f),path.join(stage,f))
  if(personal)await fs.copyFile(path.join(root,'player/voice.js'),path.join(stage,'voice.js'))
  await fs.writeFile(path.join(stage,'ui/portrait.png'),Buffer.from(portrait.png,'base64'))
  await fs.writeFile(path.join(stage,'ui/points.js'),'const faceData='+JSON.stringify({pts:portrait.pts,h:portrait.h}))
  await fs.writeFile(path.join(stage,'profile.json'),JSON.stringify({voice,id:randomUUID(),voiceProfile:personal||undefined}))
  await fs.writeFile(path.join(stage,'book.json'),JSON.stringify(book))
  await fs.cp(path.join(root,'node_modules/electron/dist'),dist,{recursive:true})
  await fs.rm(path.join(resources,'default_app.asar'),{force:true})
  const exe=path.join(dist,'Desktop Avatar.exe')
  await fs.rename(path.join(dist,'electron.exe'),exe)
  await fs.copyFile(path.join(root,'.cache/Speech.exe'),path.join(resources,'Speech.exe'))
  await fs.cp(path.join(root,'.cache/stt'),path.join(resources,'stt'),{recursive:true})
  await fs.copyFile(path.join(root,'.cache/ggml-base-q5_1.bin'),path.join(resources,'ggml-base-q5_1.bin'))
  await fs.copyFile(path.join(root,'VOICE-NOTICES.txt'),path.join(resources,'VOICE-NOTICES.txt'))
  await copyRanking(resources,personal)
  for(const f of ['app.ico','portable.nsi'])await fs.copyFile(path.join(root,f),path.join(dir,f))
  await exec(path.join(root,'node_modules/rcedit/bin/rcedit-x64.exe'),[exe,'--set-icon','app.ico','--set-version-string','ProductName','Desktop Avatar','--set-version-string','FileDescription','Desktop Avatar'],{cwd:dir,windowsHide:true})
  const {createPackage}=await import('@electron/asar')
  await createPackage(stage,path.join(resources,'app.asar'))
  progress('Compressing the Windows app. This can take a minute or two…')
  await exec(path.join(root,'.cache/nsis/Bin/makensis.exe'),['/V2','portable.nsi'],{cwd:dir,windowsHide:true})
  const tmp=destination+'.'+randomUUID()+'.tmp'
  try{
   await fs.copyFile(path.join(dir,'Avatar.exe'),tmp)
   await fs.rename(tmp,destination)
  }finally{await fs.rm(tmp,{force:true})}
 }finally{
  try{await fs.rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:300})}
  finally{process.noAsar=previous}
 }
}
module.exports={build}
