const test=require("node:test")
const assert=require("node:assert/strict")
const {spawnSync}=require("node:child_process")
const path=require("node:path"),fs=require("node:fs")
const helper=path.resolve(__dirname,"../.cache/Speech.exe")
global.window={}
for(const file of ["dsp","viseme","rig"])require("../player/ui/"+file)
const {dsp,viseme}=window.TAS

test("letter names are independent of their word-initial sounds",()=>{
 assert.deepEqual(viseme.g2p("B P M Y").map(x=>x.ph.join(" ")),["B IY","P IY","EH M","W AY"])
 assert.equal(viseme.wordPhones("yellow")[0],"Y")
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
