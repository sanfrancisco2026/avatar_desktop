// A single, explicitly started question. Shared by the preview and the player.
const micModule=typeof document==='undefined'?null:document.currentScript?.src
if(typeof AudioWorkletProcessor!=='undefined'){
 registerProcessor('question-input',class extends AudioWorkletProcessor{
  constructor(){super();this.chunk=new Float32Array(2048);this.pos=0}
  process(inputs){
   const channel=inputs[0]?.[0]
   if(channel)for(const value of channel){
    this.chunk[this.pos++]=value
    if(this.pos===this.chunk.length){this.port.postMessage(this.chunk);this.pos=0}
   }
   return true
  }
 })
}
function questionWav(chunks,rate){
 const samples=new Float32Array(chunks.reduce((count,c)=>count+c.length,0))
 let pos=0
 for(const c of chunks){samples.set(c,pos);pos+=c.length}
 const step=rate/16000,n=Math.floor(samples.length/step)
 const v=new DataView(new ArrayBuffer(44+n*2))
 const chars=(at,s)=>{for(let i=0;i<s.length;i++)v.setUint8(at+i,s.charCodeAt(i))}
 chars(0,'RIFF');v.setUint32(4,36+n*2,true);chars(8,'WAVEfmt ');v.setUint32(16,16,true)
 v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true)
 v.setUint16(32,2,true);v.setUint16(34,16,true);chars(36,'data');v.setUint32(40,n*2,true)
 for(let i=0;i<n;i++){
  const a=Math.floor(i*step),b=Math.min(samples.length,Math.max(a+1,Math.floor((i+1)*step)))
  let sum=0
  for(let k=a;k<b;k++)sum+=samples[k]
  v.setInt16(44+i*2,Math.max(-1,Math.min(1,sum/(b-a)))*32767,true)
 }
 return new Uint8Array(v.buffer)
}

function attachQuestionMic({button,input,status,before,submit,transcribe,cancelMic,available=()=>true}){
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition
 const idleTitle=transcribe?'Ask by voice on this device':'Ask by voice using browser speech recognition'
 let active,hide
 function show(message,delay=0){
  clearTimeout(hide)
  status.textContent=message
  if(delay)hide=setTimeout(()=>{status.textContent=''},delay)
 }
 function state(phase,message){
  button.dataset.state=phase
  button.title=phase==='idle'?idleTitle:phase==='live'?'Finish question':'Cancel voice input'
  button.setAttribute('aria-label',button.title)
  button.setAttribute('aria-pressed',String(phase==='live'))
  show(message)
 }
 function release(job){
  clearTimeout(job.timer)
  if(job.node){
   if(job.node.port)job.node.port.close()
   else job.node.onaudioprocess=null
   job.node.disconnect()
  }
  job.stream?.getTracks().forEach(t=>t.stop())
  job.ctx?.close().catch(()=>{})
  job.stream=job.ctx=job.node=null
 }
 function cancel(){
  if(!active)return
  const job=active;active=null
  release(job)
  if(job.processing){job.controller.abort();cancelMic?.()}
  try{job.rec?.abort()}catch{}
  state('idle','')
 }
 function fail(job,reason){
  if(active!==job)return
  cancel();show(reason,6000)
 }
 function done(job,words){
  if(active!==job)return
  const question=String(words||'').trim()
  if(!question)return fail(job,'I didn’t hear a question. Please try again.')
  if(question.length>input.maxLength)return fail(job,'Please ask a shorter question.')
  active=null;release(job);state('idle','')
  if(!available())return
  show('Heard “'+question+'”',5000)
  submit(question)
 }
 async function finish(job){
  if(active!==job||job.processing)return
  if(job.rec){job.rec.stop();return}
  if(!job.node)return cancel()
  const rate=job.ctx.sampleRate
  release(job)
  if(job.spoken<.15)return fail(job,'No speech detected. Try again or type your question.')
  job.processing=true
  state('processing','Recognizing…  Esc to cancel')
  try{
   const lang=(navigator.language||'en').slice(0,2).toLowerCase()
   done(job,await transcribe(questionWav(job.chunks,rate),lang,job.controller.signal))
  }catch{fail(job,'Couldn’t recognize speech. Try again or type your question.')}
 }
 function browserSpeech(job){
  const rec=job.rec=new SR()
  rec.lang=navigator.language||'en-US'
  rec.continuous=false;rec.interimResults=true
  rec.onstart=()=>{if(job===active)state('live','Listening…  Esc to cancel')}
  rec.onresult=e=>{
   if(job!==active)return
   const text=Array.from(e.results,r=>r[0].transcript).join(' ')
   show(text)
   if(e.results[e.results.length-1].isFinal)job.text=text
  }
  rec.onerror=e=>fail(job,e.error==='not-allowed'?'Allow microphone access or type your question.':
   e.error==='network'?'Browser voice input needs a connection.':'No speech detected. Please try again.')
  rec.onend=()=>done(job,job.text)
  rec.start()
 }
 async function start(){
  if(!available())return
  before()
  const job=active={chunks:[],spoken:0,controller:new AbortController()}
  state('starting','Opening microphone…  Esc to cancel')
  job.timer=setTimeout(()=>fail(job,'Microphone timed out. Please try again.'),35000)
  try{
   if(!transcribe)return browserSpeech(job)
   // Start audio only from the explicit click. Drop a late permission result
   // if the user has already cancelled or typed a replacement question.
   const ctx=job.ctx=new AudioContext()
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false})
   if(active!==job){stream.getTracks().forEach(t=>t.stop());return}
   job.stream=stream
   stream.getTracks().forEach(t=>t.onended=()=>fail(job,'Microphone disconnected. Please try again.'))
   if(ctx.state==='suspended')await ctx.resume()
   if(active!==job)return
   let total=0,quiet=0,floor=.003
   function receive(x){
    if(job!==active||job.processing)return
    const dt=x.length/ctx.sampleRate
    let energy=0
    for(const s of x)energy+=s*s
    const rms=Math.sqrt(energy/x.length)
    job.chunks.push(x);total+=dt
    if(rms>Math.max(.008,floor*2.8)){job.spoken+=dt;quiet=0}
    else{quiet+=dt;floor=floor*.9+rms*.1}
    if(total>=30||(job.spoken>=.18?quiet>=1:total>=8))finish(job)
   }
   if(ctx.audioWorklet&&micModule){
    try{
     await ctx.audioWorklet.addModule(micModule)
     if(job!==active)return
     job.node=new AudioWorkletNode(ctx,'question-input',{channelCount:1,channelCountMode:'explicit'})
     job.node.port.onmessage=e=>receive(e.data)
    }catch{if(job!==active)return}
   }
   if(!job.node){
    // Older embedded browsers may not support worklets from a file URL.
    job.node=ctx.createScriptProcessor(2048,1,1)
    job.node.onaudioprocess=e=>receive(e.inputBuffer.getChannelData(0).slice())
   }
   ctx.createMediaStreamSource(stream).connect(job.node)
   job.node.connect(ctx.destination) // Only the input buffer is read. Output remains silent.
   state('live','Listening…  Tap to finish or Esc to cancel')
  }catch(e){
   fail(job,e.name==='NotFoundError'?'No microphone found. You can type your question.':
    'Check microphone access in privacy settings, or type your question.')
  }
 }
 state('idle','')
 if(!transcribe&&!SR){button.disabled=true;button.title='Voice input unavailable in this browser'}
 button.onclick=()=>active?(button.dataset.state==='live'?finish(active):cancel()):start()
 input.addEventListener('input',()=>{cancel();show('')})
 input.form?.addEventListener('submit',cancel,true)
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&active){e.preventDefault();e.stopImmediatePropagation();cancel()}
 },true)
 document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel()})
 window.addEventListener('pagehide',cancel)
 return {cancel}
}
if(typeof module!=='undefined')module.exports={questionWav,attachQuestionMic}
