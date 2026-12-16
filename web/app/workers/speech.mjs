import {ort,session} from '../core/runtime.mjs'
import {clarifyLibrary} from '../core/pronunciation.mjs'
import {createPiperPhonemize} from '../vendor/piper-DeOu3H9E.js'
let current, voice, config, tail=Promise.resolve()
const url=s=>new URL('../'+s,import.meta.url).href
async function synthesize({text,name,speed}){
 if(!['joe','kristin'].includes(name))throw Error('Unknown voice')
 if(current!==name){
  await voice?.release()
  current=null;voice=null
  config=await (await fetch(url('models/'+name+'.onnx.json'))).json()
  voice=await session(name+'.onnx')
  current=name
 }
 const ids=[]
 const module=await createPiperPhonemize({
  print:line=>ids.push(...JSON.parse(line).phoneme_ids),
  printErr:msg=>console.warn(msg),
  locateFile:f=>url('vendor/piper_phonemize.'+(f.endsWith('.wasm')?'wasm':'data'))
 })
 module.callMain(['-l',config.espeak.voice,'--input',JSON.stringify([{text}]),'--espeak_data','/espeak-ng-data'])
 if(!ids.length)throw Error('No pronunciations available')
 clarifyLibrary(ids,text,config)
 const {noise_scale,length_scale,noise_w}=config.inference
 const run=await voice.run({
  input:new ort.Tensor('int64',BigInt64Array.from(ids,BigInt),[1,ids.length]),
  input_lengths:new ort.Tensor('int64',BigInt64Array.of(BigInt(ids.length)),[1]),
  scales:new ort.Tensor('float32',Float32Array.of(noise_scale,length_scale/speed,noise_w),[3])
 })
 const pcm=run.output.data.slice()
 return {pcm,rate:config.audio.sample_rate}
}
onmessage=({data:{id,value}})=>{
 tail=tail.then(async()=>{
  try{
   const audio=await synthesize(value)
   postMessage({id,value:audio},[audio.pcm.buffer])
  }catch(err){postMessage({id,error:String(err)})}
 })
}
