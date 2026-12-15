import {engine} from './jobs.mjs'
const whisper=engine('hear.mjs')
let vosk,model,loading
export const mode=()=>localStorage.recognition==='whisper'?'whisper':'vosk'
export function setMode(value){
 localStorage.recognition=value
 whisper.reset()
 if(model){model.terminate();model=null}
 loading=null
}
function loadVosk(){
 if(!vosk)vosk=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src=new URL('../vendor/vosk.js',import.meta.url).href
  script.onload=resolve
  script.onerror=()=>{vosk=null;reject(Error('Speech engine unavailable'))}
  document.head.append(script)
 })
 return loading??=vosk.then(()=>new Promise((resolve,reject)=>{
  const file=new URL('../models/vosk-small-en-us-0.15.tar.gz',import.meta.url)
  const instance=model=new window.Vosk.Model(file.href,-1)
  const timer=setTimeout(()=>reject(Error('Speech model did not start')),45000)
  instance.on('load',message=>{
   clearTimeout(timer)
   if(message.result)resolve(instance)
   else reject(Error('Could not open the speech model'))
  })
 })).catch(e=>{loading=null;throw e})
}
export function warm(){
 if(mode()==='vosk')loadVosk().catch(()=>{})
 else whisper.run('warm',{}).catch(()=>{})
}
export function cancel(){if(mode()==='whisper')whisper.reset()}

// The English recognizer returns spoken digits as words. Preserve ordinary
// prose and convert the numbers in scripture references for passage lookup.
const digits='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
function reference(text){
 const numbers=[...new Set([...digits,...tens,'hundred'])].join('|')
 const phrase=new RegExp('\\b(?:'+numbers+')(?:\\s+(?:'+numbers+'))*\\b','gi')
 const fixed=text.replace(new RegExp('^((?:please )?(?:(?:read|red|provide|recite) )?)(?:som|some|sum|salm|psalms?)\\s+(?=(?:\\d+|'+numbers+')\\b)','i'),'$1Psalm ')
 if(!/\b(?:psalms?|verses?|versus|chapter|genesis|exodus|john|matthew|mark|luke|proverbs|romans|isaiah|revelation)\b/i.test(fixed))return text
 return fixed.replace(phrase,m=>{
  let value=0
  for(const w of m.toLowerCase().split(/\s+/)){
   if(w==='hundred')value=Math.max(1,value)*100
   else if(digits.includes(w))value+=digits.indexOf(w)
   else value+=10*tens.indexOf(w)
  }
  return String(value)
 })
}
export async function transcribe(wav,language,signal){
 if(mode()==='whisper')return whisper.run('hear',{wav,language:'en'})
 const m=await loadVosk()
 signal.throwIfAborted()
 const audio=Float32Array.from(new Int16Array(wav.buffer,wav.byteOffset+44,(wav.byteLength-44)/2),s=>s/32768)
 const rec=new m.KaldiRecognizer(16000)
 try{
  return await new Promise((resolve,reject)=>{
   let first=true
   const timer=setTimeout(()=>{cancel();reject(Error('Recognition timed out'))},45000)
   function cancel(){clearTimeout(timer);signal.removeEventListener('abort',abort)}
   function abort(){cancel();reject(Error('Canceled'))}
   function finish(message){
    const value=message.result.text?.trim()
    if(value||!first){cancel();resolve(reference(value||''))}
    else {first=false;rec.retrieveFinalResult()}
   }
   signal.addEventListener('abort',abort,{once:true})
   rec.on('result',finish)
   rec.on('partialresult',finish)
   rec.on('error',abort)
   rec.acceptWaveformFloat(audio,16000)
  })
 }finally{rec.remove()}
}
