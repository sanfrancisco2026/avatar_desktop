// Read-only adaptation of rag.py's BM25 retrieval and sentence extraction.
const stop=new Set('a an and are as at be by can could did do does for from how i in is it its me of on or please say says tell that the this to what when where which who why will with would you your about explain define meaning mean according describe'.split(' '))
function terms(s){
 return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>!stop.has(t)).map(t=>t.replace(/ies$/,'y').replace(/(?<=[^s])s$/,''))
}
const pages=require('./book.json').map(c=>{
 const words=terms(c.t),tf=new Map()
 for(const w of words)tf.set(w,(tf.get(w)||0)+1)
 return {...c,tf,len:words.length}
})
const avg=pages.reduce((n,p)=>n+p.len,0)/pages.length
const idf=new Map()
for(const p of pages)for(const w of p.tf.keys())idf.set(w,(idf.get(w)||0)+1)
for(const [w,n] of idf)idf.set(w,Math.log(1+(pages.length-n+.5)/(n+.5)))
const uniq=a=>[...new Set(a)]
module.exports=function answer(input){
 const q=input.trim().toLowerCase().replace(/[?!.,]+$/,'')
 if(/^(hi|hello|hey|help|good (morning|evening))$/.test(q))return {text:'Hello! Ask me about my documents.'}
 if(/^(thanks|thank you)/.test(q))return {text:'You’re welcome!'}
 const keys=uniq(terms(q))
 const hits=pages.map(p=>{
  let score=0,count=0
  for(const w of keys){
   const f=p.tf.get(w)
   if(f){count++;score+=idf.get(w)*f*2.5/(f+1.5*(.25+.75*p.len/avg))}
  }
  return {p,score,cover:count/keys.length}
 }).filter(h=>h.cover>=.5).sort((a,b)=>b.score-a.score)
 const candidates=[]
 for(const {p,score} of hits.slice(0,9)){
  const sentences=p.t.split(/(?<=[.!?])\s+/)
  for(const [i,s] of sentences.entries()){
   if(!s.trim()||/[?]$/.test(s)||/^(Figure|Chapter|Contents) \d/.test(s))continue
   const words=terms(s),matches=keys.filter(w=>words.includes(w))
   if(!matches.length)continue
   const def=words[0]===keys[0]&&/\b(is|are|refers|means|describes)\b/i.test(s.slice(0,65))
   let rank=matches.reduce((n,w)=>n+idf.get(w),0)+score*.18+(def?4:0)
   if(/^(it|this|that|they|these) /i.test(s))rank-=.6
   if(/commonly translated|defined as|refers to/i.test(s))rank+=6
   let text=s.slice(0,480).replace(/^(\w+) \1\b/i,'$1')
   const next=sentences[i+1]
   if(next&&s.length<135&&s.length+next.length<310&&!/^Figure/.test(next)&&/[.!]$/.test(next))text+=' '+next
   candidates.push({rank,text,source:p.loc})
  }
 }
 const best=candidates.sort((a,b)=>b.rank-a.rank)[0]
 return best||{text:'I couldn’t find that in my documents. Try different keywords.'}
}
