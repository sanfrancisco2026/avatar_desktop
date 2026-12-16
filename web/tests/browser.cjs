// Optional integration check. Run while serve.py is running. Requires
// playwright-core and Chrome only on the test machine.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('node:fs')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--disable-gpu','--disable-webgl','--disable-accelerated-2d-canvas',
  '--disable-background-networking','--mute-audio','--autoplay-policy=no-user-gesture-required'
 ]})
 try{
  const context=await browser.newContext({viewport:{width:1280,height:800}})
  const p=await context.newPage()
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto('http://127.0.0.1:'+(process.env.APP_PORT||7878)+'/')
  await p.waitForSelector('#setup',{state:'hidden',timeout:90000})
  await context.setOffline(true)
  await p.reload()
  await p.waitForSelector('#figure canvas:visible')
  assert(await p.evaluate(()=>!document.createElement('canvas').getContext('webgl')))
  assert(await p.evaluate(()=>['html','body','.workspace','.stage','#figure','canvas'].every(s=>{
   const style=getComputedStyle(document.querySelector(s))
   return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.backgroundImage==='none'
  })))
  const motion=await p.evaluate(async()=>{
   const T=window.TAS,player=await import('./core/player.mjs')
   const frame=T.render.frame.bind(T.render),build=T.rig.build.bind(T.rig)
   let chunks=0,frames=0,total=0,blink=0,nod=0,brow=0,open=0,clear=true
   T.rig.build=(pts,geo,a,o,t)=>{
    blink=Math.max(blink,o.blink);nod=Math.max(nod,o.nod);brow=Math.max(brow,o.browBoost)
    return build(pts,geo,a,o,t)
   }
   const canvas=document.querySelector('#figure canvas'),ctx=canvas.getContext('2d')
   // Compare every pixel to the original photo on both sides of the neck
   // (including the rear seam), and the entire band beneath the throat.
   const collarAreas=[[0,346,220,48],[330,346,210,48],[0,394,540,121]]
   const pixels=(context,box)=>new Uint32Array(context.getImageData(...box).data.buffer)
   const original=T.render.srcCanvas.getContext('2d')
   const baseline=collarAreas.map(box=>pixels(original,box))
   let firstMismatch=null,minBreath=Infinity,maxBreath=-Infinity
   let headError=0,minChin=Infinity,maxChin=-Infinity
   function compareHead(f,p){
    // Preserve each frame's jaw opening and expression while isolating
    // the nod. Distances across the head must remain constant under pose.
    const local={...f,head:null}
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
    const chin=T.render.warpPoint(p.chin,f),base=T.render.warpPoint(p.chin,local)
    minChin=Math.min(minChin,chin.y-base.y)
    maxChin=Math.max(maxChin,chin.y-base.y)
    for(const q of [{x:270,y:4},{x:122,y:134},{x:170,y:335},{x:190,y:337},
     {x:349,y:334},{x:383,y:326},p.ext.top,p.eyeL,p.eyeR,p.ext.nose,p.mouthBot]){
     const before=distance(base,T.render.warpPoint(q,local))
     const after=distance(chin,T.render.warpPoint(q,f))
     headError=Math.max(headError,Math.abs(before-after))
    }
   }
   function compareCollar(){
    for(let k=0;k<collarAreas.length;k++){
     const area=collarAreas[k],image=pixels(ctx,area),source=baseline[k]
     for(let i=0;i<image.length;i++)if(image[i]!==source[i]){
      const x=area[0]+i%area[2],y=area[1]+Math.floor(i/area[2])
      // The curls can enter the transparent gap above the shirt on a nod.
      // Protect every source pixel of the neck and collar, including its rim.
      if(source[i]===0&&y<354&&(x<204||x>=344))continue
      return {frame:frames,x,y}
     }
    }
    return null
   }
   let narrow,wide
   T.render.frame=(f,it)=>{
    const start=performance.now()
    frame(f,it)
    total+=performance.now()-start
    minBreath=Math.min(minBreath,f.torso.ty)
    maxBreath=Math.max(maxBreath,f.torso.ty)
    compareHead(f,it.pts)
    firstMismatch??=compareCollar()
    open=Math.max(f.mouth.open,open)
    if(!narrow||f.mouth.open<narrow.f.mouth.open)narrow={f,it}
    if(!wide||f.mouth.open>wide.f.mouth.open)wide={f,it}
    if(++frames%16===0)clear&&=ctx.getImageData(1,1,1,1).data[3]===0
   }
   const text='Welcome to Avatar Studio. How can I help you today? You can speak, ask questions, or listen to the answers from saved documents. Everything works on your device when offline. You can export a portable copy from Library.'
   await player.speak(text,{voice:'kristin',speed:1.25},()=>chunks++)
   // Compare actual speech extremes on the same skull, without the slow
   // head pose or breathing. Include the mesh interpolation and compositing.
   function still({f,it}){
    frame({...f,head:null,torso:null},it)
    return ctx.getImageData(0,0,canvas.width,canvas.height).data
   }
   const closed=still(narrow),opened=still(wide)
   function changed(x,y,w,h){
    let count=0
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
     const p=(j*canvas.width+i)*4
     if(closed[p]!==opened[p]||closed[p+1]!==opened[p+1]||
        closed[p+2]!==opened[p+2]||closed[p+3]!==opened[p+3])count++
    }
    return count
   }
   const hair=changed(125,280,50,45)+changed(380,280,35,40)+
    changed(165,326,35,10)+changed(350,320,30,10)
   const collar=changed(145,360,60,85)+changed(346,360,65,85)+changed(125,415,285,65)
   const lips=changed(242,284,70,35)
   // Compare rendered curls against the same portrait moved as a rigid
   // layer. This includes the interpolated pixels between mesh vertices.
   const {jaw,head}=wide.f
   for(const sign of [-1,1]){
    const tx=3*sign,ty=4*sign
    const pose={cps:[],head:{...head,ang:0,tx,ty}}
    const curls=[[120+tx,300+ty,66,40],[348+tx,300+ty,68,34]]
    frame(pose)
    const rigid=curls.map(box=>pixels(ctx,box))
    frame({...pose,jaw:{...jaw,amount:0}})
    firstMismatch??=compareCollar()
    for(const [k,box] of curls.entries()){
     const moved=pixels(ctx,box)
     if(!moved.some(Boolean)||moved.some((v,i)=>v!==rigid[k][i]))throw Error('Lower hair drifted on side '+k)
    }
   }
   return {frames,chunks,ms:total/frames,blink,nod,brow,open,clear,hair,collar,lips,
    firstMismatch,breathRange:maxBreath-minBreath,headError,chinTravel:maxChin-minChin}
  })
  console.log('CPU speech',motion)
  assert(motion.chunks>=2&&motion.clear&&motion.frames>25)
  assert(motion.nod>.005&&motion.brow>.03&&motion.blink>.25&&motion.open>.3)
  assert.equal(motion.hair,0,'Articulation moved the lower hair')
  assert.equal(motion.collar,0,'Articulation moved the shirt')
  assert(motion.breathRange>.5,'Test must include a breathing cycle')
  assert.equal(motion.firstMismatch,null,'Collar and seams must match the source portrait')
  assert(motion.chinTravel>1,'Chin must follow the head when it nods')
  assert(motion.headError<1e-6,'Head pose stretched or compressed the face')
  assert(motion.lips>300,'The lips should still articulate')
  await p.click('[data-nav=create]')
  for(const kind of ['jpeg','partial','transparent']){
   const file=await p.evaluate(async kind=>{
    const c=document.createElement('canvas'),img=new Image()
    img.src='assets/mira.png';await img.decode()
    c.width=540;c.height=675
    const g=c.getContext('2d')
    if(kind!=='transparent'){
     g.fillStyle='#8ddb95';g.fillRect(0,0,c.width,c.height)
     if(kind==='partial')g.clearRect(0,0,60,c.height)
    }
    g.drawImage(img,0,0,c.width,c.height)
    return c.toDataURL(kind==='jpeg'?'image/jpeg':'image/png').split(',')[1]
   },kind)
   const ext=kind==='jpeg'?'jpeg':'png'
   await p.setInputFiles('#photo',{name:kind+'.'+ext,mimeType:'image/'+ext,buffer:Buffer.from(file,'base64')})
   await p.waitForFunction(()=>!document.getElementById('create').inert)
   assert(await p.isHidden('#toast'),await p.textContent('#toast'))
   const download=p.waitForEvent('download')
   await p.click('#save-portrait')
   const png=fs.readFileSync(await (await download).path(),'base64')
   const result=await p.evaluate(async png=>{
    const im=new Image();im.src='data:image/png;base64,'+png;await im.decode()
    const c=document.createElement('canvas');c.width=im.width;c.height=im.height
    const ctx=c.getContext('2d');ctx.drawImage(im,0,0)
    return [[1,2],[520,55],[500,200],[267,183]].map(([x,y])=>ctx.getImageData(x,y,1,1).data[3])
   },png)
   assert.deepEqual(result.slice(0,3),[0,0,0])
   assert(result[3]>225)
   console.log(kind,'transparent PNG passed')
  }
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
