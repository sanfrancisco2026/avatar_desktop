// node tests/check.mjs   (no external dependencies)
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import {speechParts} from '../app/core/split.mjs'
import {chunks,websiteEntries} from '../app/core/content.mjs'
import {plan,performer} from '../app/core/motion.mjs'
import {clarifyLibrary} from '../app/core/pronunciation.mjs'

const bytes=p=>readFileSync(new URL('../app/'+p,import.meta.url))
const worker=bytes('sw.js').toString()
const manifest=JSON.parse(worker.match(/^const files=(.+)$/m)[1])
for(const [file,[size,sha]] of Object.entries(manifest)){
 const data=bytes(file)
 assert.equal(data.length,size,file)
 assert.equal(createHash('sha256').update(data).digest('hex'),sha,file)
}
const window={}
vm.runInNewContext(bytes('core/answer.js').toString(),{window})
const lines=Array.from({length:16},(_,i)=>(i+1)+' Text for this verse with enough words to span a chapter.')
const book=[
 {loc:'Test.pdf · p.1',t:'Psalm 91 CPDV [Online] Title '+lines.slice(0,6).join(' ')},
 {loc:'Test.pdf · p.2',t:lines.slice(6).join(' ')+' Psalm 92 CPDV [Online] Another title.'}
]
const answer=window.createAvatarAnswer(book)
answer.warm()
const full=answer('Please read Psalm 91')
assert.equal(full.text,['Title',...lines].join('\n'))
assert.equal(full.source,'Test.pdf · p.1–2')
assert.equal(answer('Psalms 91:1-16').text,lines.join('\n'))
assert.equal(answer('Read Psalm 91 verses 3 through 6').text,lines.slice(2,6).join('\n'))
const spoken=speechParts(full.text)
assert(spoken.every(part=>part.length<=440))
assert.equal(spoken.join(' ').replaceAll('\n',' '),full.text.replaceAll('\n',' '))
assert.equal(answer('Pronounce B, P, M, Y').text,'B, P, M, Y.')
assert(chunks('Local source. '.repeat(1000),'Test').every(p=>p.t.length<=1100))
const web=websiteEntries([{url:'https://example.test/',title:'Home',text:'One line.\nSecond line.'}])
assert.equal(web[0].t,'One line.\nSecond line.')
assert(web[0].web)
for(const file of ['dsp','viseme','rig','raster','render'])vm.runInNewContext(bytes('core/'+file+'.js').toString(),{window})
const {g2p,speechText}=window.TAS.viseme
const spokenForms=text=>Array.from(g2p(text),word=>word.ph.join(' '))
const library='L AY B R EH R IY'
assert.deepEqual(spokenForms("Library, LIBRARY, libraries, library's, Library’s."),
 [library,library,library+' Z',library+' Z',library+' Z'])
assert.deepEqual(spokenForms('Creator avatar librarian'),['K R IY EY T ER','AE V AH T AA R','L AY B R EH R IY AH N'])
assert.deepEqual(spokenForms('B, P, M, Y.'),['B IY','P IY','EH M','W AY'])
const phrase='You can export a portable copy from Library.'
assert.equal(speechText(phrase),phrase)
for(const name of ['kristin','joe']){
 const config=JSON.parse(bytes('models/'+name+'.onnx.json'))
 const map=config.phoneme_id_map
 const tokens=s=>[...s].flatMap(ch=>[...map[ch],...map._])
 const raw=name==='kristin'?'lˈaɪbɹəɹi':'lˈaɪbɹɛɹi'
 const expected=name==='kristin'?'lˈaɪːbɹˌɛɹi':raw
 const sentence=word=>[...tokens('^mˌaɪ '+word+', '+word+'z.'),...map.$]
 const ids=sentence(raw)
 clarifyLibrary(ids,'My LIBRARY, libraries.',config)
 assert.deepEqual(ids,sentence(expected))
 const untouched=tokens('^laɪbɹˈɛɹiən.')
 const original=untouched.slice()
 clarifyLibrary(untouched,'Librarian.',config)
 assert.deepEqual(untouched,original)
}
const {rig,render}=window.TAS, {pts}=JSON.parse(bytes('assets/mira.json'))
function frame(points,jaw,seal=0,contact=0,pose={}){
 const input={jaw,seal,contact,energy:0,wide:0,round:0,teeth:0,pitch:0,accent:0}
 const options={gain:1,jawGain:1,expr:1,emotion:'friendly',blink:0,sway:0,body:0,smileBias:0}
 return rig.build(points,rig.derive(points,1),input,{...options,...pose},0)
}
const pose=(...args)=>frame(...args).mouth.open
const idle=pose(pts,0)
assert(idle>0.1&&idle<0.2,'Resting lips should be slightly parted.')
assert(pose(pts,.05)>idle,'Quiet syllables should move the lips.')
assert(pose(pts,.5)>pose(pts,.05)&&pose(pts,1)>.55&&pose(pts,1)<.75)
assert.equal(pose(pts,.7,1),0,'A bilabial seal must override the resting gap.')
assert.equal(pose(pts,.7,0,1),0,'A hard contact must override the resting gap.')
const parted=structuredClone(pts)
parted.mouthBot.y+=13
assert.equal(pose(parted,0),0,'Preserve the original opening of an open-mouth portrait.')
// Face-local coordinates must also work for an angled, smaller portrait.
for(const [angle,scale] of [[0,1],[.33,.6],[-.24,1.25]]){
 const c=Math.cos(angle)*scale,s=Math.sin(angle)*scale
 const map=({x,y})=>({x:x*c-y*s+80,y:x*s+y*c+45})
 const points=JSON.parse(JSON.stringify(pts,(k,v)=>Number.isFinite(v?.x)?map(v):v))
 const shut=frame(points,0,1),open=frame(points,1)
 const turned={...open,head:{...open.head,ang:.04,tx:4,ty:2},
  torso:{...open.torso,ty:scale*.8}}
 function motion(x,y,a,b){
  const q=map({x,y}),u=render.warpPoint(q,a),v=render.warpPoint(q,b)
  return Math.hypot(v.x-u.x,v.y-u.y)/scale
 }
 const hair=[[175,319],[136,323],[170,335],[190,337],[200,335],[342,332],[349,334],[368,326],[383,326],[380,288]]
 for(const [x,y] of hair){
  assert(motion(x,y,shut,open)<1e-6,'Hair moved with the jaw')
 }
 for(const [x,y] of [[220,346],[330,346],[232,357],[320,357],[204,357],[342,358],[196,369],[356,366],[212,392],[344,385],[272,420],[250,476]]){
  assert(motion(x,y,shut,turned)<1e-6,'Collar moved with the jaw, neck or breathing')
 }
 assert(motion(275,370,open,turned)>.5,'Upper neck should still follow the head')
 assert(motion(275,605,open,turned)>.3,'Chest should still move with breathing')
 assert(motion(275,363,shut,open)>3,'Chin movement was lost')
 assert(motion(277,318,shut,open)>5,'Lower lip movement was lost')
 // Compare the exact same expression with and without head pose. The
 // crown, lower curls, temples and chin must follow the same rigid transform as the eyes.
 for(const sign of [-1,1]){
  const posed=frame(points,.8,0,0,{sway:.85,nod:sign*.16,tilt:sign*.035})
  const h=posed.head,c=Math.cos(h.ang),s=Math.sin(h.ang)
  const local={...posed,head:null}
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
  for(const q of [map({x:270,y:4}),map({x:122,y:134}),points.ext.top,points.eyeL,
    points.eyeR,points.ext.cheekR,points.ext.nose,points.mouthBot,points.chin,
    ...hair.map(([x,y])=>map({x,y}))]){
   const before=render.warpPoint(q,local),after=render.warpPoint(q,posed)
   const x=before.x-h.cx,y=before.y-h.cy
   const rigid={x:h.cx+c*x-s*y+h.tx,y:h.cy+s*x+c*y+h.ty}
   assert(distance(after,rigid)<1e-6,`Head pose distorted the face or hair at ${q.x}, ${q.y}`)
   if(q===points.chin||q===points.ext.top){
    const down=(after.y-before.y)*Math.cos(angle)-(after.x-before.x)*Math.sin(angle)
    assert(sign*down>scale,'Chin and forehead should both travel with the nod')
   }
  }
 }
}
// Stationary mesh cells must preserve all RGBA bytes, including the last
// column, partial alpha and fractional mesh rows of a non-square portrait.
for(const [w,h] of [[37,55],[54,67],[41,54]]){
 const data=Uint8ClampedArray.from({length:w*h*4},(_,i)=>(i*97+7)%256)
 const ctx={createImageData:()=>({data:new Uint8ClampedArray(data.length)}),
  putImageData:frame=>assert.deepEqual(frame.data,data)}
 const paint=window.TAS.raster({data},ctx,w,h)
 paint({cps:[]},window.TAS.displace)
}
const n=180, fps=60
const segment={fps,n,energy:new Float32Array(n),accent:new Float32Array(n),pitch:new Float32Array(n)}
segment.energy.fill(.5,8,60);segment.energy.fill(.55,85,147)
segment.accent.fill(.9,18,28);segment.accent.fill(.8,103,115)
segment.cues=plan(segment,'Hello, how are you?')
assert.equal(segment.cues.breaks.length,1)
assert(segment.cues.question&&segment.cues.warm&&segment.cues.beats.length>=2)
const animate=performer(),second={...segment}
let previous=0,peakBrow=0,peakBlink=0
for(let i=0;i<2*n;i++){
 const j=i%n,contact=j===40?1:0
 const {pose,options}=animate(i/fps,i<n?segment:second,j/fps,{
  pitch:0,energy:segment.energy[j],activity:.7,accent:segment.accent[j],pclock:j/fps,
  jaw:.3,seal:contact,contact
 })
 assert(pose.pclock>=previous,'Posture must not rewind between speech clips.')
 previous=pose.pclock
 assert.equal(pose.contact,contact)
 peakBrow=Math.max(peakBrow,options.browBoost)
 peakBlink=Math.max(peakBlink,options.blink)
}
assert(peakBrow>.1&&peakBlink>.8)
const released=animate(7,null,0,{jaw:0,energy:0,pitch:0,accent:0})
assert.equal(animate(7.2,null,0,{jaw:0}).pose.jaw,0)
assert(released.pose.pclock>=previous)
console.log('Verified '+Object.keys(manifest).length+' offline files, full passages, pronunciation, lip seals, rigid nods, jaw isolation, expression timing and continuity.')
