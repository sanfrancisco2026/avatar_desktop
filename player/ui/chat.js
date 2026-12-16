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
 $('#figure').style.aspectRatio='540/'+faceData.h
 T.motion.animate(canvas,img,faceData,()=>track&&{track,ctx,start})
}
animate().catch(console.error)

// Each synthesis request fits in the speech helper's buffer. Prefetch one
// segment while playing the previous one, and cancel both on interruption.
function speechParts(text,personal=false){
 const parts=[]
 let rest=text.trim()
 // A long second segment can leave a gap while the CPU converts its tone.
 const initial=personal?65:120,following=personal?100:440
 // Prefer a short opening sentence or clause, then larger chunks for
 // continuous delivery. Leave short answers and long single words intact.
 while(rest.length>(parts.length?following:initial+30)){
  const limit=parts.length?following:initial
  const head=rest.slice(0,limit)
  let cut
  if(!parts.length){
   const sentence=head.match(/^[\s\S]{27,}?(?:[.!?](?=\s)|\n)/)
   cut=sentence?sentence[0].length:Math.max(head.lastIndexOf(', ')+1,head.lastIndexOf('; ')+1,head.lastIndexOf(': ')+1)
  }else{
   cut=Math.max(head.lastIndexOf('\n'),head.lastIndexOf('. ')+1,head.lastIndexOf('? ')+1,head.lastIndexOf('! ')+1)
  }
  if(cut<(parts.length?Math.floor(following/3):28))cut=head.lastIndexOf(' ')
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
 const parts=speechParts(text,avatar.personalVoice)
 async function prepare(part){
  const result=await avatar.speech(part)
  if(id!==turn)return
  if(!result)throw Error('Speech unavailable')
  const buf=await ctx.decodeAudioData(new Uint8Array(result.audio).buffer)
  if(id!==turn)return
  const motion=await analyse(buf,T.motion.timingOptions(buf,result.timing,part),id)
  if(id!==turn)return
  motion.cues=T.motion.plan(motion,part)
  return {buf,motion}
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
