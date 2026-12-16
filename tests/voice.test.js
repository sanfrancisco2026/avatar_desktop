const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const {spawnSync}=require('node:child_process')
const {openLocalMic}=require('../player/ui/mic')
const {profile,prepareVoice,convert,samplesFromWave,reference}=require('../player/voice')
const array={kind:'audioinput',label:'Microphone Array (Intel Smart Sound Technology)',deviceId:'array'}
function stream(id){
 const track={getSettings:()=>({deviceId:id}),stop(){this.stopped=true}}
 return {getAudioTracks:()=>[track],getTracks:()=>[track]}
}
test('prefer integrated audio input and never request video',async()=>{
 const opened=[]
 const devices={enumerateDevices:async()=>[{...array,deviceId:'default'},{...array,kind:'audiooutput'},array],
  getUserMedia:async opts=>{opened.push(opts);return stream('array')}}
 assert.equal(await openLocalMic(devices,()=>false),null)
 assert.equal(opened.length,0)
 await openLocalMic(devices)
 assert.equal(opened.length,1)
 assert.equal(opened[0].video,false)
 assert.equal(opened[0].audio.deviceId.exact,'array')
})
test('switch to the array after permission reveals labels and close the first track',async()=>{
 const first=stream('usb'),second=stream('array')
 const devices={enumerateDevices:async()=>devices.allowed?[array]:[],
  getUserMedia:async opts=>{devices.allowed=true;return opts.audio.deviceId?second:first}}
 assert.equal(await openLocalMic(devices),second)
 assert.ok(first.getTracks()[0].stopped)
 assert.ok(!second.getTracks()[0].stopped)
})
test('fall back to Windows input on disconnect, respect a permission denial',async()=>{
 let calls=0,reason='NotFoundError'
 const devices={enumerateDevices:async()=>[array],getUserMedia:async opts=>{
  calls++
  if(opts.audio.deviceId)throw Object.assign(new Error('mic'),{name:reason})
  return 'default'
 }}
 assert.equal(await openLocalMic(devices),'default')
 reason='NotAllowedError'
 await assert.rejects(openLocalMic(devices),{name:reason})
 assert.equal(calls,3)
})
test('reject unusable samples, invalid waves and malformed voice profiles',()=>{
 for(const length of [0,3*22050,21*22050])assert.throws(()=>reference(new Float32Array(length)),/4 to 20/)
 for(const constant of [0,.5,NaN,Infinity])assert.throws(()=>reference(new Float32Array(5*22050).fill(constant)))
 assert.throws(()=>samplesFromWave(Buffer.alloc(40)),/audio format/)
 for(const embedding of [[],Array(256),Array(256).fill(0),[NaN,...Array(255).fill(.5)]]){
  assert.throws(()=>profile({version:1,embedding}),/Invalid voice/)
 }
 const expected={version:1,embedding:Array(256).fill(.3)}
 assert.deepEqual(profile({...expected,raw:'recording.wav'}),expected)
 assert.equal(profile(null),null)
})
test('built-in playback bypasses conversion and canceled custom speech never plays',async()=>{
 const wav=Buffer.from('unchanged')
 assert.equal(await convert(wav,null),wav)
 assert.equal(await convert(wav,{version:1,embedding:Array(256).fill(.3)},()=>true),null)
})
const cache=path.resolve(__dirname,'../.cache')
const installed=process.platform==='win32'&&['Speech.exe','openvoice-ref_encoder.onnx','openvoice-converter.onnx']
 .every(name=>fs.existsSync(path.join(cache,name)))
test('real CPU model produces new speech with the same length as Windows audio',{skip:!installed},async t=>{
 const exe=path.join(cache,'Speech.exe')
 const speech=(args,input)=>spawnSync(exe,args,{input,windowsHide:true,maxBuffer:4000000}).stdout
 const voices=speech([]).toString().trim().split(/\r?\n/).filter(Boolean)
 if(!voices.length)return t.skip('No Windows desktop voice installed')
 const sample=speech([voices.at(-1)],'This synthetic speech is only used to verify that the local voice conversion test works with a desktop voice.')
 const result=await prepareVoice(samplesFromWave(sample))
 assert.equal(result.embedding.length,256)
 const base=speech([voices[0]],'How can I help you?')
 const a=samplesFromWave(base),b=samplesFromWave(await convert(base,result))
 assert.equal(a.length,b.length)
 assert.ok(b.some(v=>Math.abs(v)>.05))
 assert.ok(b.some((v,i)=>Math.abs(v-a[i])>.02))
})
