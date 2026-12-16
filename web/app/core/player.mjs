import {engine} from './jobs.mjs'
import {speechParts} from './split.mjs'
import {srcOf} from './library.mjs'
import {performer,plan} from './motion.mjs'

const T=window.TAS, synth=engine('speech.mjs')
const canvas=document.querySelector('#figure canvas'),img=document.querySelector('#portrait')
let model,initialized=false,imageId=0,previous,ctx,track,start=0,source,sequence=0,busy=false
const rest={jaw:0,wide:0,round:0,teeth:0,energy:0,pitch:0,accent:0,activity:0}
function frame(ms){
 if(!model)return
 if(ms-model.last>=(track||model.active?model.period:95)&&canvas.closest('.stage').clientWidth){
  model.last=ms
  const began=performance.now()
  const {pts,geo}=model
  const latency=track?Math.min(.4,ctx.outputLatency||ctx.baseLatency||0):0
  const t=ms/1000,position=track?ctx.currentTime-start-latency+.03:0
  const a=track?T.dsp.sample(track,position):rest
  try{
   const {pose,options,active}=model.motion(t,track,position,a)
   model.active=active
   const f=T.rig.build(pts,geo,pose,options,t)
   T.render.frame(f,{pts,mouth:f.mouth,strength:1,lipInner:geo.lipInner,down:{x:geo.dx,y:geo.dy},mouthWidth:geo.mouthW})
   // Slow machines can spend at most about half a core drawing. Always
   // sample the audio clock so skipping frames cannot desynchronize speech.
   model.cost=.9*model.cost+.1*(performance.now()-began)
   model.period=Math.min(80,Math.max(32,model.cost*1.85))
   canvas.hidden=false;img.hidden=true
  }catch(error){console.warn('Portrait motion paused.',error);canvas.hidden=true;img.hidden=false;model=null;return}
 }
 model.raf=requestAnimationFrame(frame)
}
export async function showAvatar(avatar){
 img.alt=avatar.name
 canvas.setAttribute('aria-label',avatar.name)
 if(previous===avatar.portrait)return
 previous=avatar.portrait
 const id=++imageId
 if(model)cancelAnimationFrame(model.raf)
 model=null
 const {pts,h}=avatar.portrait
 img.parentElement.style.aspectRatio='540/'+h
 img.hidden=false;canvas.hidden=true
 img.src=srcOf(avatar)
 try{
  await img.decode()
  if(id!==imageId)return
  if(!initialized){T.render.init(canvas);initialized=true}
  T.render.setImage(img,540,h)
  model={pts,geo:T.rig.derive(pts,1),last:-Infinity,cost:12,period:32,motion:performer()}
  frame(performance.now())
 }catch(e){if(id===imageId)console.warn('Using a still portrait.',e)}
}
export function unlock(){
 ctx??=new AudioContext()
 if(ctx.state==='suspended')ctx.resume().catch(()=>{})
}
export function stop(){
 sequence++
 if(source){source.stop();source=null}
 track=null
 if(busy){synth.reset();busy=false}
}
async function prepare(part,avatar,id){
 busy=true
 try{
  const text=T.viseme.speechText(part)
  const {pcm,rate}=await synth.run('speak',{text,name:avatar.voice,speed:avatar.speed})
  if(id!==sequence)return
  const buf=ctx.createBuffer(1,pcm.length,rate)
  buf.copyToChannel(pcm,0)
  const opts={text:part,synthesized:true}
  const movement=await new Promise(resolve=>{
   const w=new Worker(new URL('./dsp.js',import.meta.url))
   const done=value=>{clearTimeout(timer);w.terminate();resolve(value)}
   const timer=setTimeout(()=>done(null),10000)
   w.onmessage=e=>done(e.data)
   w.onerror=()=>done(null)
   w.postMessage({channels:[pcm],sampleRate:rate,opts},[pcm.buffer])
  })
  if(id!==sequence)return
  const animation=movement||T.dsp.analyse(buf,opts)
  animation.cues=plan(animation,part)
  return {buf,movement:animation}
 }catch(error){return {error}}
 finally{if(id===sequence)busy=false}
}
export async function speak(text,avatar,onPlaying){
 stop();unlock()
 const id=sequence,parts=speechParts(text)
 if(!parts.length)return
 let ready=prepare(parts.shift(),avatar,id)
 while(ready){
  const item=await ready
  if(id!==sequence)return
  if(item.error)throw item.error
  ready=parts.length?prepare(parts.shift(),avatar,id):null
  const node=ctx.createBufferSource()
  node.buffer=item.buf;node.connect(ctx.destination)
  const ended=new Promise(resolve=>node.onended=resolve)
  track=item.movement;start=ctx.currentTime;source=node
  node.start();onPlaying()
  await ended
  node.disconnect()
  if(id!==sequence)return
  track=source=null
 }
}
