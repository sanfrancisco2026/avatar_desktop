const $=s=>document.querySelector(s)
const rate=22050,maxSeconds=20
const mode=()=>$('input[name=voiceMode]:checked').value

async function decode(file){
 if(!file.size||file.size>25*1024*1024)throw Error('Choose an audio file up to 25 MB.')
 const context=new OfflineAudioContext(1,1,rate)
 let decoded
 try{decoded=await context.decodeAudioData(await file.arrayBuffer())}
 catch{throw Error('Cannot read that recording. Try a WAV or MP3 file.')}
 const n=Math.min(decoded.length,rate*maxSeconds),mono=new Float32Array(n)
 for(let c=0;c<decoded.numberOfChannels;c++){
  const channel=decoded.getChannelData(c)
  for(let j=0;j<n;j++)mono[j]+=channel[j]/decoded.numberOfChannels
 }
 return mono
}
async function resample({chunks,frames,sampleRate}){
 const length=Math.min(rate*maxSeconds,Math.round(frames*rate/sampleRate))
 if(length<4*rate)throw Error('Record at least 4 seconds of speech and try again.')
 const context=new OfflineAudioContext(1,length,rate)
 const source=context.createBufferSource()
 source.buffer=context.createBuffer(1,frames,sampleRate)
 const input=source.buffer.getChannelData(0)
 let offset=0
 for(const chunk of chunks){input.set(chunk,offset);offset+=chunk.length}
 source.connect(context.destination);source.start()
 return (await context.startRendering()).getChannelData(0)
}
export function createVoicePicker({api,stopPreview,cancelQuestion,update}){
 let current=null,selected=null
 const record=$('#recordVoice'),level=$('#voiceLevel')
 function show(message,error=false){
  $('#voiceStatus').textContent=message
  $('#voiceStatus').classList.toggle('error',error)
 }
 function render(){
  const builtin=mode()==='builtin',upload=mode()==='upload',live=!!current?.live
  $('#personal').hidden=builtin
  $('#recordPrompt').hidden=record.hidden=upload
  $('#uploadVoice').hidden=!upload
  $('#clearVoice').hidden=!selected
  $('#cancelVoice').hidden=!current
  $('#cancelVoice').disabled=!current
  level.hidden=!live
  record.classList.toggle('live',live)
  record.textContent=live?'Stop recording':selected?'Record again':'Start recording'
  if(live)record.disabled=false
  $('#voiceLabel').textContent=builtin?'Windows voice':'Base Windows voice'
  $('#voiceHint').textContent=builtin?'Choose a voice installed on Windows. Spoken questions work offline.':
   'The avatar approximates your tone using the selected voice’s pace and pronunciation. Click Listen to preview.'
 }
 function clear(){
  stopPreview()
  selected=null
  show(mode()==='upload'?'WAV, MP3, OGG, WebM or FLAC · 25 MB max · Uses the first 4–20 seconds.':'Record 4–20 seconds using your computer’s microphone.')
  update()
 }
 function begin(message){
  stopPreview();cancelQuestion()
  selected=null
  current={chunks:[],frames:0}
  show(message);update()
  return current
 }
 function cancel(message='Voice setup canceled.',error=false){
  if(!current)return
  const job=current
  current=null
  window.releaseInput(job)
  show(message,error);update()
 }
 function fail(job,e){
  if(current===job)cancel(e.message.replace(/^.*Error: /,''),true)
 }
 async function prepare(job,pcm){
  if(job!==current)return
  show('Creating your voice profile on this computer…')
  const result=await api.prepareVoice(pcm)
  if(job!==current)return
  selected=result
  current=null
  show('Voice ready · '+(pcm.length/rate).toFixed(1)+' seconds used. Click Listen to check it.')
  update()
 }
 async function finish(job){
  if(job!==current||!job.live)return
  job.live=false
  window.releaseInput(job)
  show('Processing recording…');update()
  try{await prepare(job,await resample(job))}catch(e){fail(job,e)}
 }
 async function start(){
  const job=begin('Opening microphone…')
  const active=()=>current===job
  job.timer=setTimeout(()=>{if(active())cancel('Microphone timed out. Please try again.',true)},15000)
  try{
   const ctx=job.ctx=new AudioContext()
   const stream=await window.openLocalMic(navigator.mediaDevices,active)
   if(!active()){stream?.getTracks().forEach(track=>track.stop());return}
   job.stream=stream
   job.sampleRate=ctx.sampleRate
   const track=stream.getAudioTracks()[0]
   track.onended=()=>{if(active())cancel('Microphone disconnected. Please try again.',true)}
   if(ctx.state==='suspended')await ctx.resume()
   if(!active())return
   function receive(x){
    if(!active()||!job.live)return
    job.chunks.push(x);job.frames+=x.length
    const t=job.frames/job.sampleRate
    let energy=0
    for(const s of x)energy+=s*s
    level.value=Math.min(1,Math.sqrt(energy/x.length)*8)
    if(Math.floor(t)!==job.seconds){
     job.seconds=Math.floor(t)
     show('Recording · '+job.seconds+' / 20 s · '+(track.label||'Local microphone'))
    }
    if(t>=maxSeconds)finish(job)
   }
   await window.connectInput(job,receive,active)
   if(!active())return
   clearTimeout(job.timer)
   job.timer=setTimeout(()=>finish(job),22000)
   job.live=true
   level.value=0
   show('Recording…');update()
  }catch(e){
   if(active())cancel(e.name==='NotFoundError'?'No microphone found. Try uploading a recording.':
    'Cannot open the microphone. Check Windows microphone privacy settings.',true)
  }
 }
 for(const radio of document.querySelectorAll('input[name=voiceMode]'))radio.onchange=clear
 $('#voice').onchange=stopPreview
 $('#uploadVoice').onclick=()=>$('#voiceFile').click()
 $('#voiceFile').onchange=async e=>{
  const file=e.target.files[0]
  e.target.value=''
  if(!file||current)return
  const job=begin('Reading audio…')
  try{await prepare(job,await decode(file))}catch(e){fail(job,e)}
 }
 record.onclick=()=>current?finish(current):start()
 $('#clearVoice').onclick=clear
 $('#cancelVoice').onclick=()=>cancel()
 window.addEventListener('keydown',e=>{if(e.key==='Escape')cancel()})
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&current?.ctx)cancel()})
 window.addEventListener('pagehide',()=>cancel())
 return {busy:()=>!!current,ready:()=>mode()==='builtin'||!!selected,
  profile:()=>mode()==='builtin'?null:selected,render}
}
