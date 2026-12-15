import createWhisper from '../vendor/shout.wasm.js'
let instance,pending
async function start(){
 if(!self.crossOriginIsolated)throw Error('Voice input needs an isolated browser window. Use the supplied local server.')
 const w=await createWhisper({
  print:()=>{}, printErr:()=>{}, onProgress:()=>{}, onNewSegment:()=>{},
  onTranscribed:result=>pending?.(result.transcription.map(s=>s.text).join(' ').replace(/\s+/g,' ').replace(/\[[^\]]*\]/g,'').trim()),
  onCanceled:()=>pending?.('')
 })
 const file=await fetch(new URL('../models/ggml-base-q5_1.bin',import.meta.url))
 if(!file.ok)throw Error('Missing Whisper model')
 w.FS_createDataFile('/','model.bin',new Uint8Array(await file.arrayBuffer()),true,true,true)
 w.init('model.bin','')
 return w
}
onmessage=async({data:{id,value,type}})=>{
 try{
  const w=await (instance??=start())
  if(type==='warm')return postMessage({id,value:true})
  const samples=Float32Array.from(new Int16Array(value.wav.buffer,value.wav.byteOffset+44,(value.wav.byteLength-44)/2),n=>n/32768)
  const text=await new Promise(resolve=>{
   pending=resolve
   w.transcribe(samples,value.language,Math.min(4,navigator.hardwareConcurrency||2),false,0,false,true,false)
  })
  postMessage({id,value:text})
 }catch(err){postMessage({id,error:String(err)})}
 finally{pending=null}
}

