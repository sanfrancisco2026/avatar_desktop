const $=s=>document.querySelector(s), T=window.TAS, canvas=$('canvas'), img=$('img')
let muted=false,ctx,src,track,start,turn=0,pass=false
function stop(){
 turn++;avatar.control('stop');src?.stop();src=null;track=null
}
$('#exit').onclick=()=>avatar.control('close')
$('#min').onclick=()=>avatar.control('minimize')
$('#hide').onclick=()=>{$('#bubble').hidden=true;stop()}
const sound=$('#sound'),icon=sound.innerHTML
sound.onclick=()=>{
 muted=!muted;stop()
 sound.innerHTML=muted?'∕':icon
 sound.classList.toggle('muted',muted)
 sound.title=muted?'Unmute':'Mute'
 sound.setAttribute('aria-label',sound.title)
}
window.onkeydown=e=>{if(e.key==='Escape')$('#hide').click()}
window.onmousemove=e=>{
 const clear=e.target===document.documentElement||e.target===document.body
 if(pass!==clear){pass=clear;avatar.control(pass?'pass':'catch')}
}
$('form').onsubmit=async e=>{
 e.preventDefault()
 let input=$('input'),question=input.value.trim()
 if(!question)return
 input.value='';input.focus();stop()
 let id=turn
 const {text,source}=await avatar.ask(question)
 if(id!==turn)return
 $('#reply').textContent=text;$('#reply').scrollTop=0
 $('#source').textContent=source?source:''
 $('#source').scrollTop=0
 $('#bubble').hidden=false
 if(muted)return
 try{
  await speak(text,id)
 }catch(err){if(id===turn)$('#source').textContent+=' · Speech unavailable'}
}
async function animate(){
 await img.decode()
 const {pts,h}=faceData, geo=T.rig.derive(pts,1)
 $('#figure').style.aspectRatio='540/'+h
 T.render.init(canvas);T.render.setImage(img,540,h)
 const rest={jaw:0,wide:0,round:0,teeth:0,energy:0,pitch:0,accent:0}
 let last=-1
 function frame(ms){
  if(ms-last<(track?15:65))return requestAnimationFrame(frame)
  last=ms
  const latency=track?Math.min(.4,ctx.outputLatency||ctx.baseLatency||0):0
  const t=ms/1000,a=track?T.dsp.sample(track,ctx.currentTime-start-latency+.03):rest
  const f=T.rig.build(pts,geo,a,{gain:1,jawGain:1,sway:.72,expr:1,emotion:'friendly',smileBias:0,body:.32,blink:Math.max(0,1-Math.abs(t%4.7-3.1)*9),breathe:true,eyeContact:true,openScale:1},t)
  T.render.frame(f,{pts,mouth:f.mouth,strength:1,lipInner:geo.lipInner,down:{x:geo.dx,y:geo.dy},mouthWidth:geo.mouthW})
  img.hidden=true
  requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
animate().catch(console.error)

// Each synthesis request fits in the speech helper's buffer. Prefetch one
// segment while playing the previous one, and cancel both on interruption.
function speechParts(text){
 const parts=[]
 let rest=text.trim()
 while(rest.length>440){
  const head=rest.slice(0,440)
  let cut=Math.max(head.lastIndexOf('\n'),head.lastIndexOf('. ')+1,head.lastIndexOf('? ')+1,head.lastIndexOf('! ')+1)
  if(cut<150)cut=head.lastIndexOf(' ')
  if(cut<1)cut=440
  parts.push(rest.slice(0,cut).trim())
  rest=rest.slice(cut).trimStart()
 }
 if(rest)parts.push(rest)
 return parts
}
async function speak(text,id){
 ctx??=new AudioContext()
 await ctx.resume()
 if(id!==turn)return
 const parts=speechParts(text)
 async function prepare(part){
  const result=await avatar.speech(part)
  if(id!==turn)return
  if(!result)throw Error('Speech unavailable')
  const buf=await ctx.decodeAudioData(new Uint8Array(result.audio).buffer)
  const timing=result.timing
  const valid=timing?.phones?.length && Math.abs(timing.duration-buf.duration)<.045
  return {buf,opts:valid?{phones:timing.phones}:{text:part}}
 }
 const load=part=>prepare(part).catch(()=>null)
 let ready=load(parts[0])
 for(let i=0;i<parts.length;i++){
  const segment=await ready
  if(id!==turn)return
  if(!segment)throw Error('Speech unavailable')
  const {buf,opts}=segment
  track=T.dsp.analyse(buf,opts)
  const current=src=ctx.createBufferSource()
  current.buffer=buf;current.connect(ctx.destination)
  const ended=new Promise(resolve=>{current.onended=resolve})
  start=ctx.currentTime+.025;current.start(start)
  if(i+1<parts.length)ready=load(parts[i+1])
  await ended
  if(id!==turn)return
  track=null;src=null
 }
}
