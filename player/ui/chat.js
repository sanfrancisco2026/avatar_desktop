const $=s=>document.querySelector(s), T=window.TAS, canvas=$('canvas'), img=$('img')
let muted=false,ctx,src,track,start,turn=0,pass=false
let worker,analysis
function openWorker(){
 try{
  const active=worker=new Worker('dsp.js')
  active.onmessage=e=>{
   if(active!==worker)return
   const job=analysis;analysis=null
   job?.resolve(e.data)
  }
  active.onerror=e=>{
   e.preventDefault()
   if(active!==worker)return
   worker.terminate();worker=null
   const job=analysis;analysis=null
   job?.resolve(null)
  }
 }catch{worker=null}
}
openWorker()
// Opening the Windows output device can take several hundred milliseconds.
// Do it during startup, with a retry on first speech if the device was busy.
try{ctx=new AudioContext()}catch{}
// One segment in flight. Keep the original audio for playback and only
// transfer copies to the worker. A missing worker falls back to local DSP.
async function analyse(buf,opts,id){
 if(worker){
  const channels=Array.from({length:buf.numberOfChannels},(_,i)=>buf.getChannelData(i).slice())
  const result=await new Promise(resolve=>{
   analysis={resolve}
   worker.postMessage({channels,sampleRate:buf.sampleRate,opts},channels.map(c=>c.buffer))
  })
  if(result||id!==turn)return result
 }
 return T.dsp.analyse(buf,opts)
}
function stop(){
 turn++;avatar.control('stop');src?.stop();src=null;track=null
 if(analysis){
  worker.terminate();analysis.resolve(null);analysis=null
  openWorker()
 }
}
const mic=attachQuestionMic({
 button:$('#mic'),input:$('input'),status:$('#micStatus'),before:stop,
 transcribe:(wav,lang)=>avatar.transcribe(wav,lang),cancelMic:avatar.cancelMic,
 submit:question=>{$('input').value=question;$('form').requestSubmit()}
})
$('#exit').onclick=()=>{mic.cancel();avatar.control('close')}
$('#min').onclick=()=>{mic.cancel();avatar.control('minimize')}
$('#hide').onclick=()=>{mic.cancel();$('#bubble').hidden=true;stop()}
function expandReply(open){
 $('#bubble').classList.toggle('expanded',open)
 $('#expand').textContent=open?'Collapse':'Expand'
 $('#expand').setAttribute('aria-expanded',String(open))
}
$('#expand').onclick=()=>expandReply(!$('#bubble').classList.contains('expanded'))
const sound=$('#sound')
sound.onclick=()=>{
 muted=!muted;stop()
 sound.setAttribute('aria-pressed',String(muted))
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
 const checking=setTimeout(()=>{
  if(id!==turn)return
  expandReply(false)
  $('#reply').textContent='Checking the saved sources…'
  $('#source').textContent=''
  $('#expand').hidden=true
  $('#bubble').hidden=false
 },180)
 const {text,display,source}=await avatar.ask(question).catch(()=>({text:'I couldn’t check the saved sources. Please try again.'})).finally(()=>clearTimeout(checking))
 if(id!==turn)return
 expandReply(false)
 $('#reply').textContent=display||text;$('#reply').scrollTop=0
 $('#source').textContent=source?source:''
 $('#source').scrollTop=0
 $('#bubble').hidden=false
 $('#expand').hidden=!['#reply','#source'].some(s=>$(s).scrollHeight>$(s).clientHeight)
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
 // Prefer a short opening sentence or clause, then larger chunks for
 // continuous delivery. Leave short answers and long single words intact.
 while(rest.length>(parts.length?440:150)){
  const limit=parts.length?440:120
  const head=rest.slice(0,limit)
  let cut
  if(!parts.length){
   const sentence=head.match(/^[\s\S]{27,}?(?:[.!?](?=\s)|\n)/)
   cut=sentence?sentence[0].length:Math.max(head.lastIndexOf(', ')+1,head.lastIndexOf('; ')+1,head.lastIndexOf(': ')+1)
  }else{
   cut=Math.max(head.lastIndexOf('\n'),head.lastIndexOf('. ')+1,head.lastIndexOf('? ')+1,head.lastIndexOf('! ')+1)
  }
  if(cut<(parts.length?150:28))cut=head.lastIndexOf(' ')
  if(cut<1){
   cut=rest.search(/\s/)
   if(cut<1||cut>440)cut=440
  }
  parts.push(rest.slice(0,cut).trim())
  rest=rest.slice(cut).trimStart()
 }
 if(rest)parts.push(rest)
 return parts
}
async function speak(text,id){
 ctx??=new AudioContext()
 const parts=speechParts(text)
 async function prepare(part){
  const result=await avatar.speech(part)
  if(id!==turn)return
  if(!result)throw Error('Speech unavailable')
  const buf=await ctx.decodeAudioData(new Uint8Array(result.audio).buffer)
  if(id!==turn)return
  const timing=result.timing
  const valid=timing?.phones?.length && Math.abs(timing.duration-buf.duration)<.045
  const opts=valid?{phones:timing.phones}:{text:part}
  return {buf,motion:await analyse(buf,opts,id)}
 }
 const load=part=>prepare(part).catch(()=>null)
 let ready=load(parts[0])
 if(ctx.state==='suspended')await ctx.resume()
 for(let i=0;i<parts.length;i++){
  const segment=await ready
  if(id!==turn)return
  if(!segment)throw Error('Speech unavailable')
  const {buf,motion}=segment
  track=motion
  const current=src=ctx.createBufferSource()
  current.buffer=buf;current.connect(ctx.destination)
  const ended=new Promise(resolve=>{current.onended=resolve})
  start=ctx.currentTime;current.start(start)
  if(i+1<parts.length)ready=load(parts[i+1])
  await ended
  if(id!==turn)return
  track=null;src=null
 }
}
