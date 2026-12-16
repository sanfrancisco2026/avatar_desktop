const test=require("node:test")
const assert=require("node:assert/strict")
const {spawnSync}=require("node:child_process")
const path=require("node:path"),fs=require("node:fs")
const helper=path.resolve(__dirname,"../.cache/Speech.exe")
global.window={}
for(const file of ["dsp","viseme","rig","motion"])require("../player/ui/"+file)
const {dsp,viseme}=window.TAS

test("letter names are independent of their word-initial sounds",()=>{
 assert.deepEqual(viseme.g2p("B P M Y").map(x=>x.ph.join(" ")),["B IY","P IY","EH M","W AY"])
 assert.equal(viseme.wordPhones("yellow")[0],"Y")
})

test("English fallback keeps the library glide and uses the spoken syllables",()=>{
 const word="L AY B R EH R IY"
 const text="Library, LIBRARY, libraries, library's, library’s, librarian, Creator, avatar."
 assert.deepEqual(viseme.g2p(text).map(x=>x.ph.join(" ")),
  [word,word,word+" Z",word+" Z",word+" Z",word+" AH N","K R IY EY T ER","AE V AH T AA R"])
 const {timingOptions}=window.TAS.motion,phones=[{p:"B",t0:0,t1:.05}]
 assert.deepEqual(timingOptions({duration:1},{duration:1,phones},text),{phones})
 for(const timing of [null,{duration:2,phones},{duration:1,phones:[]}]){
  assert.deepEqual(timingOptions({duration:1},timing,text),{text,synthesized:true})
 }
})

test("Windows voices pronounce Library and slash-separated letters without reading the separators",{skip:!fs.existsSync(helper)},t=>{
 const run=(args,input="")=>spawnSync(helper,args,{input,windowsHide:true,maxBuffer:16000000,timeout:18000})
 const voices=run([]).stdout.toString().trim().split(/\r?\n/).filter(v=>/^Microsoft (David|Zira) Desktop$/.test(v))
 if(!voices.length)return t.skip("David and Zira unavailable")
 const library="L AY B R EH R IY"
 for(const name of voices){
  for(const [input,expected] of [["Library. Libraries. Library's.",[library,library+" Z",library+" Z"].join(" ")],["B/P/M/Y","B IY P IY EH M W AY"]]){
   const {status,stderr}=run([name,"--timed"],input)
   assert.equal(status,0)
   assert.equal(JSON.parse(stderr).phones.map(phone=>phone.p).join(" "),expected,name)
  }
 }
})

test("one Windows speech session frames each reply and resets phoneme timing",{skip:!fs.existsSync(helper)},t=>{
 const voices=spawnSync(helper,[],{windowsHide:true}).stdout.toString().trim().split(/\r?\n/)
 const name=voices.find(v=>/^Microsoft (David|Zira) Desktop$/.test(v))
 if(!name)return t.skip("David and Zira unavailable")
 const prompts=["B, P, M, Y.","First line.\nSecond line.","B, P, M, Y."]
 const input=prompts.map(s=>Buffer.from(s).toString("base64")+"\n").join("")
 const {stdout,status}=spawnSync(helper,[name,"--server"],{input,windowsHide:true,maxBuffer:16000000,timeout:18000})
 assert.equal(status,0)
 let offset=0
 for(const [i] of prompts.entries()){
  const size=stdout.readUInt32LE(offset),extra=stdout.readUInt32LE(offset+4)
  offset+=8
  const wav=stdout.subarray(offset,offset+size)
  assert.equal(wav.toString("ascii",0,4),"RIFF")
  assert.equal(wav.readUInt32LE(4)+8,wav.length)
  offset+=size
  const {phones,duration}=JSON.parse(stdout.toString("utf8",offset,offset+extra))
  offset+=extra
  const seconds=wav.readUInt32LE(wav.indexOf("data")+4)/wav.readUInt32LE(28)
  assert.ok(Math.abs(seconds-duration)<.045)
  if(i!==1)assert.equal(phones.map(x=>x.p).join(" "),"B IY P IY EH M W AY")
 }
 assert.equal(offset,stdout.length)
})

test("installed US voices supply calibrated phonemes, including pauses",{skip:!fs.existsSync(helper)},t=>{
 const run=(args,input="")=>spawnSync(helper,args,{input,windowsHide:true,maxBuffer:16000000})
 const voices=run([]).stdout.toString().trim().split(/\r?\n/).filter(v=>/^Microsoft (David|Zira) Desktop$/.test(v))
 if(!voices.length)return t.skip("David and Zira unavailable")
 for(const name of voices){
  const {status,stdout:wav,stderr}=run([name,"--timed"],"B, P, M, Y.")
  assert.equal(status,0)
  const {phones,duration}=JSON.parse(stderr)
  assert.deepEqual(phones.map(x=>x.p),["B","IY","P","IY","EH","M","W","AY"])
  const offset=wav.indexOf("data")+8
  const samples=Float32Array.from(new Int16Array(wav.buffer,wav.byteOffset+offset,wav.readUInt32LE(offset-4)/2),v=>v/32768)
  const sampleRate=wav.readUInt32LE(24)
  assert.ok(Math.abs(samples.length/sampleRate-duration)<.045)
  const tr=dsp.analyse({numberOfChannels:1,length:samples.length,sampleRate,getChannelData:()=>samples},{phones})
  assert.equal(tr.align.mode,"exact")
  for(const q of phones.filter(p=>["B","P","M"].includes(p.p))){
   const slice=tr.contact.slice(Math.floor(q.t0*tr.fps),Math.ceil(q.t1*tr.fps))
   assert.ok(slice.includes(1),name+" "+q.p)
  }
 }
})
