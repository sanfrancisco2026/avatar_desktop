// OpenVoice V2 tone conversion. The UI sends only a mono 22.05 kHz excerpt.
// An export contains the speaker vector, never the original recording.
const path=require('node:path')
const {fft}=require('./ui/dsp')
const packaged=__dirname.endsWith('.asar')
const assets=packaged?path.join(__dirname,'../ranking'):path.join(__dirname,'../.cache')
const rate=22050,hop=256,size=1024,bins=513
const windowFn=Float32Array.from({length:size},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/size))
let ort,models
function load(){
 if(!models){
  ort=require(packaged?path.join(assets,'node_modules/onnxruntime-node'):'onnxruntime-node')
  const open=name=>ort.InferenceSession.create(path.join(assets,'openvoice-'+name+'.onnx'),{
   executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1,
   enableCpuMemArena:false,extra:{session:{'intra_op.allow_spinning':'0'}}
  })
  models=Promise.all([open('ref_encoder'),open('converter')]).catch(e=>{models=null;throw e})
 }
 return models
}
function profile(value){
 if(value==null)return null
 const a=value.embedding
 if(value.version!==1||!Array.isArray(a)||a.length!==256||
    !Array.from(a).every(v=>Number.isFinite(v)&&Math.abs(v)<1000)||!a.some(v=>Math.abs(v)>.0001))
  throw Error('Invalid voice profile. Choose a voice sample again.')
 return {version:1,embedding:a.slice()}
}
function reference(pcm){
 if(!(pcm instanceof Float32Array)||pcm.length<rate*4||pcm.length>rate*20)
  throw Error('Choose a voice sample of 4 to 20 seconds.')
 let peak=0,voiced=0,crossings=0
 for(let i=0;i<pcm.length;i+=441){
  let power=0
  for(let j=i;j<Math.min(i+441,pcm.length);j++){
   const v=pcm[j]
   if(!Number.isFinite(v)||Math.abs(v)>2)throw Error('Invalid audio samples.')
   peak=Math.max(peak,Math.abs(v))
   power+=v*v
   if(j&&v*pcm[j-1]<0)crossings++
  }
  if(power/441>.004**2)voiced++
 }
 if(peak<.015||voiced<75||crossings<100)throw Error('Too little speech. Speak clearly for at least 4 seconds.')
 // Normalize the recording so that moderate input gain differences are harmless.
 return Float32Array.from(pcm,x=>x*.9/peak)
}
function spectrum(pcm){
 const frames=Math.ceil(pcm.length/hop)
 const data=new Float32Array(frames*bins),re=new Float64Array(size),im=new Float64Array(size)
 for(let t=0;t<frames;t++){
  for(let i=0;i<size;i++){
   const j=t*hop+i-384
   const pos=j<0?-j:j>=pcm.length?2*pcm.length-2-j:j
   re[i]=(pcm[pos]||0)*windowFn[i]
  }
  im.fill(0);fft(re,im)
  for(let k=0;k<bins;k++)data[t*bins+k]=Math.sqrt(re[k]*re[k]+im[k]*im[k]+1e-6)
 }
 return data
}
const tensor=(v,dims)=>new ort.Tensor('float32',v,dims)
async function encode(spec){
 const [encoder]=await load()
 const {se}=await encoder.run({spec:tensor(spec,[1,spec.length/bins,bins])})
 return se.data
}
async function prepareVoice(samples){
 const pcm=reference(samples)
 const embedding=Array.from(await encode(spectrum(pcm)))
 return profile({version:1,embedding})
}
function samplesFromWave(input){
 const b=Buffer.from(input.buffer,input.byteOffset,input.byteLength)
 if(b.length<44||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,16)!=='WAVEfmt '||
    b.readUInt16LE(20)!==1||b.readUInt16LE(22)!==1||b.readUInt16LE(34)!==16)throw Error('Unsupported Windows audio format.')
 const sr=b.readUInt32LE(24)
 let pos=12
 while(pos+8<=b.length&&b.toString('ascii',pos,pos+4)!=='data'){
  const n=b.readUInt32LE(pos+4);pos+=8+n+(n%2)
 }
 if(pos+8>b.length||sr<8000||sr>192000)throw Error('Invalid Windows speech.')
 const count=b.readUInt32LE(pos+4)/2
 if(count<1||count%1||pos+8+count*2>b.length||count>sr*100)throw Error('Invalid speech length.')
 const src=new Float32Array(count)
 for(let i=0;i<count;i++)src[i]=b.readInt16LE(pos+8+i*2)/32768
 if(sr===rate)return src
 return Float32Array.from({length:Math.round(count*rate/sr)},(_,i)=>{
  const t=i*sr/rate,k=Math.floor(t)
  return src[k]+(src[Math.min(k+1,count-1)]-src[k])*(t-k)
 })
}
function wave(samples){
 const b=Buffer.alloc(44+2*samples.length)
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16)
 b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28)
 b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40)
 let peak=0
 for(const s of samples)peak=Math.max(peak,Math.abs(s))
 if(!Number.isFinite(peak)||peak<.0001)throw Error('Could not render this voice.')
 const gain=Math.min(3,.94/peak)
 for(let i=0;i<samples.length;i++)b.writeInt16LE(Math.round(samples[i]*gain*32767),44+2*i)
 return b
}
// Keep the renderer and speech server available while ONNX runs. Bound the
// working set on long answers and crossfade the overlapping decoder output.
async function convert(audio,value,cancelled=()=>false){
 const target=profile(value)
 if(!target)return audio
 if(cancelled())return null
 const pcm=samplesFromWave(audio),spec=spectrum(pcm),frames=spec.length/bins
 const [,decoder]=await load()
 const src_se=tensor(await encode(spec),[1,256,1])
 if(cancelled())return null
 const tgt_se=tensor(Float32Array.from(target.embedding),[1,256,1])
 const result=new Float32Array(pcm.length)
 const step=384,overlap=16
 const noise=new Float32Array(frames*192)
 for(let i=0;i<noise.length;i+=2){
  const r=Math.sqrt(-2*Math.log(1-Math.random())),a=2*Math.PI*Math.random()
  noise[i]=r*Math.cos(a);noise[i+1]=r*Math.sin(a)
 }
 for(let offset=0;offset<frames;offset+=step){
  if(cancelled())return null
  const start=Math.max(0,offset-overlap),end=Math.min(frames,offset+step),n=end-start
  const input=new Float32Array(bins*n),z=new Float32Array(192*n)
  for(let k=0;k<bins;k++)for(let j=0;j<n;j++)input[k*n+j]=spec[(start+j)*bins+k]
  for(let k=0;k<192;k++)z.set(noise.subarray(k*frames+start,k*frames+end),k*n)
  const {wav}=await decoder.run({spec:tensor(input,[1,bins,n]),noise:tensor(z,[1,192,n]),src_se,tgt_se})
  if(cancelled())return null
  const y=wav.data
  if(y.length!==n*hop)throw Error('Unexpected voice output duration.')
  for(let i=0,p=start*hop;i<y.length&&p<result.length;i++,p++){
   const w=offset?Math.min(1,i/(overlap*hop)):1
   result[p]=result[p]*(1-w)+y[i]*w
  }
 }
 return wave(result)
}
module.exports={prepareVoice,convert,profile,reference,samplesFromWave,wave}
