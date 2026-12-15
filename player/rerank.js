// Run the question and each candidate together on the CPU. No network, model
// prompts or generated facts. The output is one relevance logit per pair.
const fs=require('node:fs'),path=require('node:path')
const assets=__dirname.endsWith('.asar')?path.join(__dirname,'../ranking'):path.join(__dirname,'../.cache')
const runtime=__dirname.endsWith('.asar')?path.join(assets,'node_modules/onnxruntime-node'):'onnxruntime-node'
let ready,reader
function openModel(ort,name){
 return ort.InferenceSession.create(path.join(assets,name),{
  executionProviders:['cpu'],intraOpNumThreads:3,interOpNumThreads:1,
  extra:{session:{'intra_op.allow_spinning':'0'}}
 })
}
async function init(){
 const ort=require(runtime)
 const words=fs.readFileSync(path.join(assets,'reranker-vocab.txt'),'utf8').trimEnd().split(/\r?\n/)
 const vocab=new Map(words.map((s,i)=>[s,i]))
 const session=await openModel(ort,'reranker.onnx')
 return {ort,vocab,session}
}

// Uncased BERT basic tokenization and greedy longest-match WordPiece.
function encode(value,vocab,limit){
 const text=value.normalize('NFD').toLowerCase().replace(/\p{Mn}|\p{Cf}/gu,'')
 const ids=[]
 for(const [token] of text.matchAll(/\p{Script=Han}|[\p{L}\p{N}]+|[^\s\p{C}]/gu)){
  if(ids.length>=limit)break
  if(vocab.has(token)){ids.push(vocab.get(token));continue}
  const start=ids.length
  let offset=0
  if(token.length>100){ids.push(100);continue}
  while(offset<token.length){
   let end=token.length,part
   while(end>offset){
    part=vocab.get((offset?'##':'')+token.slice(offset,end))
    if(part!==undefined)break
    end--
   }
   if(end===offset){ids.length=start;ids.push(100);break}
   ids.push(part);offset=end
  }
 }
 return ids.slice(0,limit)
}

async function rank(question,passages,checkAnswer=false){
 if(typeof question!=='string'||question.length>500||!Array.isArray(passages)||passages.length>48||
    !passages.every(p=>typeof p==='string'&&p.length<=1600))throw Error('Invalid question or candidate passages.')
 const {ort,vocab,session:ranker}=await (ready??=init())
 const session=checkAnswer?await (reader??=openModel(ort,'qa.onnx')):ranker
 const prefix=[101,...encode(question,vocab,96),102]
 const inputs=passages.map((p,index)=>({index,ids:[...prefix,...encode(p,vocab,192),102]}))
 inputs.sort((a,b)=>a.ids.length-b.ids.length)
 const result=[]
 for(let start=0;start<inputs.length;start+=8){
  const batch=inputs.slice(start,start+8),width=batch.at(-1).ids.length
  const dims=[batch.length,width],size=batch.length*width
  const ids=new BigInt64Array(size),mask=new BigInt64Array(size),types=new BigInt64Array(size)
  for(const [i,row] of batch.entries()){
   const pos=i*width
   ids.set(row.ids.map(BigInt),pos)
   mask.fill(1n,pos,pos+row.ids.length)
   types.fill(1n,pos+prefix.length,pos+row.ids.length)
  }
  const tensor=data=>new ort.Tensor('int64',data,dims)
  const output=await session.run({input_ids:tensor(ids),attention_mask:tensor(mask),token_type_ids:tensor(types)})
  batch.forEach((row,i)=>{
   if(!checkAnswer){result[row.index]=output.logits.data[i];return}
   // Compare the best answer span with the model's no-answer ([CLS]) score.
   // Only original source sentences are ever displayed or spoken.
   const left=output.start_logits.data,right=output.end_logits.data
   const pos=i*width,end=pos+row.ids.length-1
   let best=-Infinity
   for(let a=pos+prefix.length;a<end;a++){
    for(let b=a;b<Math.min(end,a+40);b++)best=Math.max(best,left[a]+right[b])
   }
   result[row.index]=best-left[pos]-right[pos]
  })
 }
 return result
}
module.exports={rank}
