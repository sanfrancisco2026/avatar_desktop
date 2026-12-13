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
 $('#bubble').hidden=false
 if(muted)return
 try{
  ctx??=new AudioContext();await ctx.resume()
  const bytes=await avatar.speech(text)
  if(id!==turn)return
  if(!bytes)throw Error('Speech unavailable')
  const buf=await ctx.decodeAudioData(new Uint8Array(bytes).buffer)
  if(id!==turn)return
  track=T.dsp.analyse(buf,{text})
  src=ctx.createBufferSource();src.buffer=buf;src.connect(ctx.destination)
  src.onended=()=>{if(id===turn){track=null;src=null}}
  start=ctx.currentTime;src.start()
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
  if(ms-last<(track?32:65))return requestAnimationFrame(frame)
  last=ms
  const t=ms/1000,a=track?T.dsp.sample(track,ctx.currentTime-start+.055):rest
  const f=T.rig.build(pts,geo,a,{gain:1,jawGain:1,sway:.72,expr:1,emotion:'friendly',smileBias:0,body:.32,blink:Math.max(0,1-Math.abs(t%4.7-3.1)*9),breathe:true,eyeContact:true,openScale:1},t)
  T.render.frame(f,{pts,mouth:f.mouth,strength:1,lipInner:geo.lipInner,down:{x:geo.dx,y:geo.dy},mouthWidth:geo.mouthW})
  img.hidden=true
  requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
animate().catch(console.error)
