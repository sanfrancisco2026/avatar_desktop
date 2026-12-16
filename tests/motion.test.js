const test=require('node:test')
const assert=require('node:assert/strict')
global.window={}
for(const name of ['dsp','rig','raster','render','motion'])require('../player/ui/'+name)
const {rig,render,motion}=window.TAS

test('Head and hair turn together, independently of lip contact, collar and breathing',()=>{
 for(const angle of [0,.33,-.24]){
  const c=Math.cos(angle),s=Math.sin(angle)
  const point=(x,y)=>({x:270+x*c-y*s,y:360+x*s+y*c})
  const pts={chin:point(0,0),eyeL:point(-50,-165),eyeR:point(50,-165),
   mouthL:point(-45,-72),mouthR:point(45,-72),mouthTop:point(0,-72),mouthBot:point(0,-72)}
  const geo=rig.derive(pts,1)
  function pose(jaw,contact=0){
   return rig.build(pts,geo,{jaw,contact,wide:0,round:0,teeth:0,energy:0,pitch:0,accent:0},
    {gain:1,jawGain:1,expr:1,emotion:'friendly',blink:0,sway:0,body:0,smileBias:0},0)
  }
  const width=540,height=640,data=new Uint8ClampedArray(4*width*height).fill(255)
  // Hair touches a high collar on the left. Leave a clear gap on the right.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const u=(x-270)*c+(y-360)*s,v=(y-360)*c-(x-270)*s
   if(u>70&&v>-19&&v<-6)data[(y*width+x)*4+3]=0
  }
  const shoulders=rig.shoulderContact({data,width,height},pts.chin,geo)
  assert.deepEqual(shoulders,{left:true,right:false})
  assert.deepEqual(rig.shoulderContact({data,width,height},point(0,600),geo),{left:false,right:false})
  const idle=pose(0),closed=pose(.7,1),open=pose(1)
  assert(idle.mouth.open>.1&&idle.mouth.open<.2)
  assert.equal(closed.mouth.open,0)
  assert(open.mouth.open>.5&&open.mouth.open<.75)
  for(const sign of [-1,1]){
   const head={...open.head,tx:3*sign,ty:4*sign,ang:.025*sign}
   const nod={...open,head,torso:{...open.torso,ty:1}}
   const C=Math.cos(head.ang),S=Math.sin(head.ang)
   const near=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<1e-6)
   const curls=[point(-100,-28),point(100,-28),point(-80,-27),point(80,-27)]
   for(const q of curls)near(render.warpPoint(q,closed),render.warpPoint(q,open))
   for(const q of [...curls,point(0,-350),pts.eyeL,pts.eyeR,pts.mouthBot,pts.chin]){
    const a=render.warpPoint(q,open),x=a.x-head.cx,y=a.y-head.cy
    near(render.warpPoint(q,nod),{x:head.cx+C*x-S*y+head.tx,y:head.cy+S*x+C*y+head.ty})
   }
   for(const q of [point(-70,-4),point(70,-4),point(-85,12),point(85,12),point(0,65)])
    near(render.warpPoint(q,nod),q)
   const raised={...nod,jaw:{...nod.jaw,shoulders}}
   near(render.warpPoint(point(-80,-28),raised),point(-80,-28))
   for(const q of [point(80,-28),point(-125,-33),pts.chin])
    near(render.warpPoint(q,raised),render.warpPoint(q,nod))
  }
 }
})

test('Expressions follow emphasis, keep phoneme closures and ease out across segments',()=>{
 const fps=60,n=180,track={fps,n,energy:new Float32Array(n),pitch:new Float32Array(n),accent:new Float32Array(n)}
 track.energy.fill(.55,8,57);track.energy.fill(.65,85,147)
 track.accent.fill(.9,18,28);track.accent.fill(.8,103,115)
 track.cues=motion.plan(track,'Hello, how are you?')
 assert(track.cues.question&&track.cues.warm&&track.cues.beats.length>=2)
 assert.equal(track.cues.breaks.length,1)
 const perform=motion.performer(),next={...track}
 let clock=0,lift=0,nod=0,blink=0
 for(let i=0;i<2*n;i++){
  const j=i%n,contact=j===40?1:0
  const {pose,options}=perform(i/fps,i<n?track:next,j/fps,{energy:track.energy[j],pitch:0,
   activity:.7,accent:track.accent[j],pclock:j/fps,jaw:.4,contact})
  assert(pose.pclock>=clock)
  clock=pose.pclock
  assert.equal(pose.contact,contact)
  lift=Math.max(lift,options.browBoost);nod=Math.max(nod,options.nod);blink=Math.max(blink,options.blink)
 }
 assert(lift>.1&&nod>.01&&blink>.8)
 assert.equal(perform(6,null,0,{}).pose.jaw,.4)
 assert.equal(perform(6.2,null,0,{}).pose.jaw,0)
})
