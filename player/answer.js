// Read-only adaptation of rag.py's BM25 retrieval and sentence extraction.
const stop=new Set('a an and are as at be by can could did do does for from how i in is it its me of on or please say says tell that the this to what when where which who why will with would you your about explain define meaning mean according describe'.split(' '))
function terms(s){
 return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>!stop.has(t)).map(t=>t.replace(/ies$/,'y').replace(/(?<=[^s])s$/,''))
}
const pages=require('./book.json').map(c=>{
 const words=terms((c.title||'')+' '+c.t),tf=new Map()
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
 const practice=q.match(/^(?:(?:please )?(?:say|pronounce|read) (?:the )?(?:letters?[: ]+)?|letters?[: ]+)([a-z](?:[\s,;-]+(?:and\s+)?[a-z])*)$/)
 if(practice)return {text:practice[1].replace(/\band\b/g,'').toUpperCase().match(/[A-Z]/g).join(', ')+'.'}
 if(/^(hi|hello|hey|help|good (morning|evening))$/.test(q))return {text:'Hello! Ask me about my saved sources.'}
 if(/^(thanks|thank you)/.test(q))return {text:'You’re welcome!'}
 const full=passage(q)
 if(full)return full
 const keys=uniq(terms(q.replace(/\b(?:give|provide|share|show|want|know|more|all|everything|information|details?|detailed|overview|website|site|regarding|available|their|there|some|your|our|us|i'd|like)\b/g,' ')))
 const hits=pages.map(p=>{
  let score=0,count=0
  for(const w of keys){
   const f=p.tf.get(w)
   if(f){count++;score+=idf.get(w)*f*2.5/(f+1.5*(.25+.75*p.len/avg))}
  }
  return {p,score,cover:count/keys.length}
 }).filter(h=>h.cover>=.5).sort((a,b)=>b.score-a.score)
 if(hits[0]?.p.web){
  // Return related evidence in reading order, keeping each page's URL.
  const relevant=hits.filter(h=>h.p.web&&h.score>=hits[0].score*.25).slice(0,12)
  const seen=new Set(),sources=new Set(),paragraphs=[]
  const concise=/\b(brief|briefly|short|quick)\b/.test(q)
  let length=0
  for(const {p} of relevant){
   const sentences=p.t.split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean)
   const weights=sentences.map(s=>{
    const words=new Set(terms(s))
    return keys.reduce((n,k)=>n+(words.has(k)?idf.get(k):0),0)
   })
   const peak=Math.max(...weights)
   const lines=[]
   for(const [i,s] of sentences.entries()){
    const match=peak?weights[i]>=peak*.35:i===0
    const following=i>0&&(peak?weights[i-1]>=peak*.35:i===1)
    if(!match&&!following)continue
    const key=s.toLowerCase().replace(/\s+/g,' ')
    if(seen.has(key)||(!lines.length&&s.length<3))continue
    if(length+s.length>2600)break
    seen.add(key);lines.push(s);length+=s.length
    if(concise||lines.length>=5)break
   }
   if(lines.length){paragraphs.push(lines.join(' '));sources.add(p.loc)}
   if(concise&&paragraphs.length||paragraphs.length>=4||length>=1900)break
  }
  if(paragraphs.length)return {text:paragraphs.join('\n\n'),source:[...sources].join('\n')}
 }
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
   let text=s.replace(/^(\w+) \1\b/i,'$1')
   const next=sentences[i+1]
   if(next&&s.length<135&&s.length+next.length<310&&!/^Figure/.test(next)&&/[.!]$/.test(next))text+=' '+next
   candidates.push({rank,text,source:p.loc})
  }
 }
 const best=candidates.sort((a,b)=>b.rank-a.rank)[0]
 return best||{text:'I couldn’t find that in my saved sources. Try different keywords.'}
}

// Join chunks in source order, keeping page offsets for citations. The player
// warms this index while loading the window, ahead of the first question.
const titles = 'Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|[12] Samuel|[12] Kings|[12] Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Song of Songs|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|[123] John|John|Acts|Romans|[12] Corinthians|Galatians|Ephesians|Philippians|Colossians|[12] Thessalonians|[12] Timothy|Titus|Philemon|Hebrews|James|[12] Peter|Jude|Revelation|Tobit|Judith|Wisdom|Sirach|Baruch|[12] Maccabees|Chapter|Section|Article|Lesson|Part'
const request=new RegExp('\\b('+titles+'|ps\\.?)\\s+(?:chapter\\s+)?(\\d{1,4})\\b','i')
const heading=new RegExp('\\b('+titles+')\\s+(\\d{1,4})\\b(?!:\\d)(?:\\s+([A-Z]{2,8})\\s+\\[Online\\])?','gi')
const canonical=s=>s.toLowerCase().replace(/^(psalms|ps\.?)$/,'psalm')
let sections
module.exports.warm=()=>{sections??=indexSections()}
function indexSections(){
 const docs=[]
 for(const {t,loc} of pages){
  const name=loc.replace(/ · p\.\d+$/,'')
  if(docs.at(-1)?.name!==name)docs.push({name,text:'',offsets:[]})
  const doc=docs.at(-1)
  if(doc.text)doc.text+=' '
  doc.offsets.push({start:doc.text.length,loc})
  doc.text+=t
 }
 const result=new Map()
 for(const doc of docs){
  const all=[...doc.text.matchAll(heading)]
  // An edition marker distinguishes running headings from inline references.
  const marked=all.filter(m=>m[3])
  const heads=marked.length?marked:all
  for(const [i,m] of heads.entries()){
   const key=canonical(m[1])+' '+Number(m[2])
   const start=m.index+m[0].length,end=heads[i+1]?.index??doc.text.length
   if(!result.has(key))result.set(key,[])
   result.get(key).push({doc,start,end})
  }
 }
 return result
}
function passage(q){
 const ref=request.exec(q)
 if(!ref)return
 const tail=q.slice(ref.index+ref[0].length)
 const range=tail.match(/^\s*(?::|[,;\s]*\b(?:verses?|versus|vv?\.?)\s*)\s*(\d+)(?:\s*(?:[-–—]|to|through)\s*(\d+))?/i)
 if(!range&&/\b(explain|summary|summari[sz]e|meaning|mean|interpret|why|who)\b/i.test(q))return
 const key=canonical(ref[1])+' '+Number(ref[2])
 sections??=indexSections()
 const found=sections.get(key)
 if(!found)return
 const {doc,start,end}=found.reduce((a,b)=>a.end-a.start>=b.end-b.start?a:b)
 const body=doc.text.slice(start,end).trimEnd()
 const markers=[]
 // A verse number must occur in sequence. Ignore references such as John 3:16.
 for(const m of body.matchAll(/(?:^|\s)(\d{1,3})[.)]?(?=\s+\S)/g)){
  if(Number(m[1])===markers.length+1)markers.push(m.index+m[0].search(/\d/))
 }
 let from=0,to=body.length
 if(range){
  const a=Number(range[1]),b=Number(range[2]||range[1])
  if(a<1||b<a||b>markers.length)return {text:'I couldn’t locate that verse range in this passage.',source:doc.name}
  from=markers[a-1];to=markers[b]??body.length
 }
 const cuts=[from,...markers.filter(n=>n>from&&n<to),to]
 const lines=cuts.slice(1).map((n,i)=>body.slice(cuts[i],n).trim()).filter(Boolean)
 if(!lines.length)return
 const location=pos=>doc.offsets.findLast(x=>x.start<=start+pos)?.loc||doc.name
 const first=location(from),last=location(to-1)
 const source=first===last?first:first+'–'+last.split(' · p.').at(-1)
 return {text:lines.join('\n'),source}
}
