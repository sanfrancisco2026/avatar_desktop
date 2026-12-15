// node tests/check.mjs   (no external dependencies)
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import vm from 'node:vm'
import {speechParts} from '../app/core/split.mjs'
import {chunks,websiteEntries} from '../app/core/content.mjs'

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
for(const file of ['dsp','rig'])vm.runInNewContext(bytes('core/'+file+'.js').toString(),{window})
const {rig}=window.TAS, {pts}=JSON.parse(bytes('assets/mira.json'))
function pose(points,jaw,seal=0,contact=0){
 const input={jaw,seal,contact,energy:0,wide:0,round:0,teeth:0,pitch:0,accent:0}
 const options={gain:1,jawGain:1,expr:1,emotion:'friendly',blink:0,sway:0,body:0,smileBias:0}
 return rig.build(points,rig.derive(points,1),input,options,0).mouth.open
}
const idle=pose(pts,0)
assert(idle>0.1&&idle<0.2,'Resting lips should be slightly parted.')
assert(pose(pts,.05)>idle,'Quiet syllables should move the lips.')
assert(pose(pts,.5)>pose(pts,.05)&&pose(pts,1)>.55&&pose(pts,1)<.75)
assert.equal(pose(pts,.7,1),0,'A bilabial seal must override the resting gap.')
assert.equal(pose(pts,.7,0,1),0,'A hard contact must override the resting gap.')
const parted=structuredClone(pts)
parted.mouthBot.y+=13
assert.equal(pose(parted,0),0,'Preserve the original opening of an open-mouth portrait.')
console.log('Verified '+Object.keys(manifest).length+' offline files, complete passages, speech splitting, letters, lip movement and content parsing.')
