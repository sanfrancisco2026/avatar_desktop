((T)=>{
'use strict'
// Design reference: LongCat-Video's single-audio driver takes five adjacent
// audio frames per video frame and retains context between clips. Here the
// inputs are small local DSP tracks and the output is facial controls.
// No video model, generated frames or optical flow are required.
const clamp=(v,lo=0,hi=1)=>Math.min(hi,Math.max(lo,v))
const ease=x=>(x=clamp(x),x*x*(3-2*x))
const pulse=(t,centre,rise,fall)=>ease(1-Math.abs(t-centre)/(t<centre?rise:fall))

// Select distinct stressed syllables, using pitch as well as level, and
// leave space between gestures. Keep exact phoneme timing for the lips.
function plan(track,text){
 const {n,fps,energy,pitch,accent}=track,hop=Math.max(1,Math.round(fps/32))
 const beats=[],breaks=[],score=new Float32Array(n)
 let start=-1,end=0,silent=0
 for(let i=0;i<n;i++){
  let level=0,stress=0,tone=0
  for(let k=-2;k<=2;k++){
   const j=clamp(i+k*hop,0,n-1),weight=(3-Math.abs(k))/9
   level+=energy[j]*weight
   stress+=accent[j]*weight
   tone+=pitch[j]*weight
  }
  if(level<.075){silent++;continue}
  if(start===-1)start=i/fps
  else if(silent>=fps*.19){
   breaks.push((i-silent/2)/fps)
  }
  silent=0;end=i/fps
  score[i]=clamp(.46*level+.38*stress+.32*Math.max(0,tone))
 }
 for(let i=1;i<n-1;i++){
  if(score[i]<.22||score[i]<score[i-1]||score[i]<=score[i+1])continue
  const peak={time:i/fps,strength:score[i]},last=beats.at(-1)
  if(!last||peak.time-last.time>.79)beats.push(peak)
  else if(peak.strength>last.strength&&peak.time-last.time<.38)beats[beats.length-1]=peak
 }
 return {start,end,beats,breaks,question:/\?\s*$/.test(text),warm:/\b(hello|welcome|glad|thanks|thank you|happy)\b/i.test(text)}
}

function performer(){
 let lastTime=null,prior=null,base=0,clock=0,serial=0
 let blinkAt=-10,nextBlink=0,glanceAt=-10,glanceSide=1
 let engagement=0,lift=0,nod=0,smile=0,tilt=0,stress=0,tone=0,level=0
 let releasedAt=-1,lastPose=null
 return function update(now,track,position,input){
  const dt=lastTime===null?0:clamp(now-lastTime,0,.12)
  if(lastTime===null)nextBlink=now+2.25
  lastTime=now
  const approach=(v,target,tau)=>v+(target-v)*(1-Math.exp(-dt/tau))
  const cues=track?.cues
  if(track!==prior){
   if(track){base=clock;serial++;releasedAt=-1}
   else releasedAt=now
   prior=track
  }
  const p={...input}
  if(track){
   clock=base+Math.max(0,p.pclock||0)
   lastPose=p
  }else if(lastPose&&releasedAt>=0){
   // A stopped answer relaxes into the listening pose instead of snapping.
   const hold=1-ease((now-releasedAt)/.16)
   for(const k of ['jaw','round','wide','teeth','seal','contact'])p[k]=(lastPose[k]||0)*hold
   if(!hold)lastPose=null
  }
  p.pclock=clock
  engagement=approach(engagement,track?(input.activity||0):0,track ? .13 : .46)
  level=approach(level,input.energy||0,.14)
  stress=approach(stress,input.accent||0,.12)
  tone=approach(tone,input.pitch||0,.17)
  p.activity=engagement;p.energy=level;p.accent=stress;p.pitch=tone
  let beat=0,dip=0,pause=false,opening=0,finish=0
  if(cues&&cues.start>=0){
   opening=pulse(position,cues.start+.11,.21,.42)
   finish=pulse(position,cues.end-.07,.35,.22)
   pause=cues.breaks.some(t=>Math.abs(position-t)<.105)
   for(const {time,strength} of cues.beats){
    if(Math.abs(position-time)>.55)continue
    // Brows lead a stressed word, followed by a small head movement.
    beat=Math.max(beat,strength*pulse(position,time-.075,.21,.32))
    dip+=strength*(pulse(position,time+.09,.16,.38)-.46*pulse(position,time-.115,.2,.12))
   }
  }
  const question=cues?.question?finish:0
  lift=approach(lift,.33*opening+.52*beat+.35*question,.065)
  nod=approach(nod,.095*dip-.035*opening-.055*question+.023*finish,.08)
  smile=approach(smile,-.07*engagement+.065*beat+(cues?.warm ? .14 : 0)*opening+.09*finish,.19)
  tilt=approach(tilt,.028*Math.sin(1.9*serial+clock*1.35)*engagement-.014*question,.36)
  if(now>=nextBlink||(pause&&now-blinkAt>2.25)){
   blinkAt=now
   nextBlink=now+3.7+1.15*Math.sin(now*2.13+.37)
   if(pause){glanceAt=now;glanceSide*=-1}
  }
  const blink=pulse(now,blinkAt+.09,.09,.155)
  const glance=glanceSide*pulse(now,glanceAt+.15,.09,.31)
  const options={gain:1,jawGain:1,openScale:1,sway:.82,expr:1,emotion:'friendly',
   smileBias:smile,body:.38,blink,breathe:true,eyeContact:true,
   browBoost:lift,nod,tilt,glance,cheekLift:beat*.085}
  return {pose:p,options,active:!!track||now-blinkAt<.33||!!lastPose||engagement>.06}
 }
}

// Preserve the installed voice's timing whenever it matches the decoded WAV.
// Other voices and incomplete timing records use the spoken text and audio.
function timingOptions(buffer,timing,text){
 if(timing?.phones?.length&&Math.abs(timing.duration-buffer.duration)<.045){
  return {phones:timing.phones}
 }
 return {text,synthesized:true}
}

// Creator and exported avatars share the same clock, expressions and rig.
// getPlayback returns the active Web Audio segment or null while listening.
function animate(canvas,img,{pts,h},getPlayback){
 const geo=T.rig.derive(pts,1),update=performer()
 T.render.init(canvas)
 const pixels=T.render.setImage(img,540,h)
 geo.shoulders=T.rig.shoulderContact(pixels,pts.chin,geo)
 let raf,last=-Infinity,cost=0,active=false
 function frame(ms){
  const playing=getPlayback(),track=playing?.track
  const period=track||active?clamp(cost*1.85,25,80):90
  if(ms-last>=period){
   last=ms
   const began=performance.now(),t=ms/1000
   // Sample the audio clock even if a slow CPU skips a frame.
   const ctx=playing?.ctx
   const latency=track?Math.min(.4,ctx.outputLatency||ctx.baseLatency||0):0
   const position=track?ctx.currentTime-playing.start-latency+.03:0
   const state=update(t,track,position,T.dsp.sample(track,position))
   active=state.active
   const f=T.rig.build(pts,geo,state.pose,state.options,t)
   T.render.frame(f,{pts,mouth:f.mouth,strength:1,lipInner:geo.lipInner,
    down:{x:geo.dx,y:geo.dy},mouthWidth:geo.mouthW})
   cost=.9*cost+.1*(performance.now()-began)
   canvas.hidden=false;img.hidden=true
  }
  raf=requestAnimationFrame(frame)
 }
 raf=requestAnimationFrame(frame)
 return ()=>{cancelAnimationFrame(raf);canvas.hidden=true;img.hidden=false}
}
T.motion={plan,performer,timingOptions,animate}
})(window.TAS)
