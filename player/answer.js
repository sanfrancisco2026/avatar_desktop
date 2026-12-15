// The creator preview and portable player use exactly the same offline index.
function createAvatarAnswer(book){
 const stop=new Set(('a an and are as at be by can could did do does for from how i in is it its me of on or please say says tell that the this to what when where which who why will with would you your about explain define meaning mean according describe '+
  'give provide share show want know more all everything information detail details detailed comprehensive complete overview summary summarize summarise regarding some their there our us like briefly brief quickly quick short concise fully thorough thoroughly answer response question was were has have had been should could may get find currently also please s').split(' '))
 const aliases=new Map([
  ['price','cost'],['pricing','cost'],['fee','cost'],['charge','cost'],['tuition','cost'],['pay','cost'],
  ['perk','benefit'],['advantage','benefit'],
  ['include','benefit'],['included','benefit'],['eligibility','eligible'],
  ['application','apply'],['applying','apply'],
  ['founded','found'],['founder','found'],['established','found'],['started','start'],
  ['located','location'],['address','location'],['situated','location'],
  ['opening','open'],['closing','close'],['closed','close'],['opened','open'],
  ['hour','time'],['timing','time'],['schedule','time'],['duration','time'],
  ['built','build'],['building','build'],['fashioned','build'],['constructed','build'],
  ['led','lead'],['born','birth'],['killed','kill'],['slain','kill'],['slew','kill'],['slay','kill'],
  ['child','children'],
  ['refundable','refund'],['phone','telephone'],['mobile','telephone']
 ])
 // Separate the subject from common questions about it. A query about
 // several aspects of membership can be answered by different passages.
 const aspects=new Set('cost benefit eligible requirement location time date contact deadline process step apply limit condition option refund email telephone'.split(' '))
 function terms(s){
  s=s.normalize('NFKC').replace(/\b(?:available|open) (?:only )?to\b/gi,' eligible ')
   .replace(/\b(?:due date|last date|cut[- ]off)\b/gi,' deadline ').replace(/\be-mail\b/gi,'email')
   .replace(/\bemail address\b/gi,'email').replace(/\b(phone|telephone|mobile) number\b/gi,'telephone')
  return (s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(t=>!stop.has(t))
   .map(t=>t.length>3?t.replace(/ies$/,'y').replace(/(?<=[^siu])s$/,''):t)
   .map(t=>aliases.get(t)||t)
 }
 const pages=book.map((c,index)=>{
  const words=terms((c.title||'')+' '+c.t),tf=new Map()
  for(const w of words)tf.set(w,(tf.get(w)||0)+1)
  return {...c,index,tf,len:words.length}
 })
 const avg=pages.reduce((n,p)=>n+p.len,0)/pages.length||1
 const idf=new Map()
 for(const p of pages)for(const w of p.tf.keys())idf.set(w,(idf.get(w)||0)+1)
 for(const [w,n] of idf)idf.set(w,Math.log(1+(pages.length-n+.5)/(n+.5)))
 const uniq=a=>[...new Set(a)]
 const sourceName=loc=>loc.replace(/ · p\.\d+$/,'')
 const fingerprint=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%$€£₹+.-]+/gu,' ').trim().replace(/[.]+$/,'')
 const scoreTerms=keys=>keys.reduce((s,k)=>s+(idf.get(k)||0),0)
 const missing=()=>({text:'I couldn’t find a reliable answer to that question in my saved sources.'})
 const sites=indexWebsites()
 function answer(input,rank){
  const q=input.trim().toLowerCase().replace(/[?!.,]+$/,'')
   .replace(/^(?:please\s+)?(?:can|could|would) you (?:please )?(?:tell me |let me know )?/,'')
   .replace(/^(?:please |tell me |i(?:'d| would) like to know )(?=what |where |who |how |when |why |which )/,'')
   .replace(/^(what|where|when|who|how)['’]s\b/,'$1 is')
  const practice=q.match(/^(?:(?:please )?(?:say|pronounce|read) (?:the )?(?:letters?[: ]+)?|letters?[: ]+)([a-z](?:[\s,;-]+(?:and\s+)?[a-z])*)$/)
  if(practice)return {text:practice[1].replace(/\band\b/g,'').toUpperCase().match(/[A-Z]/g).join(', ')+'.'}
  if(/^(hi|hello|hey|help|good (morning|evening))$/.test(q))return {text:'Hello! Ask me about my saved sources.'}
  if(/^(thanks|thank you)( so much)?$/.test(q))return {text:'You’re welcome!'}
  const full=passage(q)
  if(full)return full
  const separate=q.split(/\s+(?:and|also)\s+(?=(?:who|when|where|why|how|what|which)\b)/)
  if(separate.length===2&&separate.every(s=>terms(s).some(w=>!aspects.has(w)&&idf.has(w)))){
   const parts=separate.map(part=>answer(part,rank))
   return rank?Promise.all(parts).then(combine):combine(parts)
  }
  const brief=/\b(brief|briefly|short|quick|quickly|concise|one sentence)\b/.test(q)
  const site=websiteAnswer(q,brief,rank)
  if(site)return site
  const topic=q.replace(/\bwhat (?:do i|will i|can i) get\b/g,'benefits')
   .replace(/\bpay for admission\b/g,'pay')
   .replace(/\b(?:how much|how many|how long|what time|what date|(?:which|what) days?|how often|what year|where exactly|what kind of)\b/g,' ')
   .replace(/\b(?:ferry|bus|taxi|train|boat) ride\b/g,s=>s.split(' ')[0])
   .replace(/\b(?:who can join|who can become a member)\b/g,'membership eligible')
   .replace(/\b(?:how do i join|how can i join)\b/g,'apply membership')
   .replace(/\b(?:i'd|in depth|one sentence|much|many|should|need|using|based|both|my|any|these|those|(?:saved |uploaded |provided )?(?:sources?|documents?|files?|websites?|sites?|(?:web )?links?|content|materials?|notes?))\b/g,' ')
  const keys=uniq(terms(topic))
  const want=k=>{if(!keys.includes(k))keys.push(k)}
  if(/\bhow much\b/.test(q)&&!/\b(time|water|energy|space|weight)\b/.test(q))want('cost')
  if(/\b(what time|how long|how often)\b/.test(q))want('time')
  if(/\b(what date|(?:which|what) days?|what year)\b/.test(q))want('date')
  if(/\bwhere (?:is|are|can i find)\b/.test(q)&&!/\b(born|held|made|found|based|built)\b/.test(q))want('location')
  const subject=keys.filter(k=>!aspects.has(k))
  const focus=subject.length?subject:keys
  const overview=!keys.length&&/\b(?:summary|summari[sz]e|overview|everything|all|about|information|details|describe|explain|know|comprehensive)\b/.test(q)
  if(!keys.length&&!overview)return missing()
  const requested=keys.filter(k=>aspects.has(k))
  const broad=overview||/\b(?:describe|summari[sz]e|overview|tell me about|what should i know|explain|give me (?:more |detailed )?(?:information|details)|everything about)\b/.test(q)
  const multiple=requested.length>=2&&/\b(?:and|also|plus)\b|,/.test(q)
  if(!overview&&!multiple&&(!broad||requested.some(k=>k!=='option'))){
   return direct(q,keys,subject,requested,rank)
  }
  const hits=[]
  for(const p of pages){
   let score=0,count=0
   for(const w of keys){
    const f=p.tf.get(w)
    if(f){count++;score+=idf.get(w)*f*2.5/(f+1.5*(.25+.75*p.len/avg))}
   }
   if(overview||(count&&subject.every(w=>p.tf.has(w))))hits.push({p,score,count})
  }
  hits.sort((a,b)=>b.count-a.count||b.score-a.score)
  if(hits.length)return compose(hits,keys,focus,brief,overview,broad,multiple)
  return missing()
 }

 // Keep web chunks in page order. Navigation, logos and running footers are
 // poor evidence. The host and the title identify the site even when the
 // question spells a compound brand as several separate words.
 function indexWebsites(){
  const groups=new Map()
  for(const p of pages){
   if(!p.web)continue
   const url=p.loc.match(/^https?:\/\/(?:www\.)?([^/?#]+)([^?#]*)/i)
   if(!url)continue
   const host=url[1].toLowerCase(),path=url[2]||'/'
   if(!groups.has(host))groups.set(host,{host,docs:new Map()})
   const site=groups.get(host)
   if(!site.docs.has(p.loc))site.docs.set(p.loc,{loc:p.loc,path,title:p.title||'',lines:[]})
   site.docs.get(p.loc).lines.push(...p.t.split(/\n+/).map(s=>s.trim()).filter(Boolean))
  }
  for(const site of groups.values()){
   site.docs=[...site.docs.values()]
   site.home=site.docs.find(p=>/^\/(?:index\.html?)?$/.test(p.path))||site.docs[0]
   const slug=site.host.split('.')[0]
   const names=site.home.title.split(/\s*[|–—]\s*|\s+-\s+/)
   site.name=names.find(n=>compact(n)===compact(slug))||slug
   site.slug=compact(site.name)
   // Limit each page to its main text while leaving the raw snapshot intact.
   for(const p of site.docs){
    const end=p.lines.findIndex((s,i)=>i>=3&&(/^(?:©|all rights reserved|sister sites$)/i.test(s)||
     (compact(s)===site.slug&&p.lines.slice(i+1,i+5).some(t=>/^(explore|contact|quick links)$/i.test(t)))))
    if(end>=0)p.lines=p.lines.slice(0,end)
   }
  }
  return [...groups.values()]
 }
 function compact(text){return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')}
 function removeName(q,site){
  const pieces=q.replaceAll('www.'+site.host,site.name).replaceAll(site.host,site.name).split(/\s+/)
  for(let i=0;i<pieces.length;++i){
   let test=''
   for(let j=i;j<pieces.length&&j<i+8;j++){
    test+=compact(pieces[j])
    if(test===site.slug&&test.length>=3)return [...pieces.slice(0,i),...pieces.slice(j+1)].join(' ')
    if(!site.slug.startsWith(test))break
   }
  }
 }
 function websiteAnswer(q,brief,rank){
  if(!sites.length)return
  const named=sites.find(site=>removeName(q,site)!==undefined)
  const site=named||(sites.length===1?sites[0]:null)
  if(!site){
   const exact=sites.flatMap(s=>s.docs).flatMap(p=>p.lines.map((s,i)=>({s,p,i})))
    .filter(({s})=>s.endsWith('?')&&compact(s)===compact(q))
   if(exact.length===1){
    const {p,i}=exact[0],text=p.lines[i+1]
    if(text&&text.length<1300&&!text.endsWith('?'))return {text,source:p.loc}
   }
   return
  }
  const query=(named?removeName(q,site):q).trim().replace(/\s+/g,' ')
  const docs=site.docs,home=site.home
  const audience=s=>s.toLowerCase().replace(/\b(?:teachers?|educators?|professors?)\b/g,'faculty')
   .replace(/\b(?:learners?|pupils?)\b/g,'student').replace(/\b(?:universities|colleges|schools)\b/g,'institution')
   .replace(/\b(students|researchers|institutions|professionals)\b/g,w=>w.slice(0,-1))
  const words=uniq(terms(audience(query).replace(/\bavailable to\b/g,'available for')))
  if(/\bhow much\b/.test(query)&&!words.includes('cost'))words.push('cost')
  const role=words.find(w=>/^(faculty|student|researcher|institution|professional)$/.test(w))
  const details=words.filter(w=>!['key','main','major','top','important','various','different','function','functionality','feature','capability','offering','overview','service','offer','available','use','used','people','help','platform','website','product','tool','benefit','advantage','site','purpose','work','only','list','highlight','this','company','hi','please','provide','provided','include','unique','specific','core','basic','special','primary',role].includes(w))
  // Exact FAQ headings are stronger than mentions of their keywords in
  // unrelated pages. Keep the whole answer, including conditions after "Yes".
  const fingerprintQ=s=>compact(s.replace(/^(?:q(?:uestion)?[:.]\s*)/i,''))
  const target=fingerprintQ(query)
  if(target.length>=6){
   for(const p of docs){
    const i=p.lines.findIndex(s=>s.endsWith('?')&&(fingerprintQ(s)===target||
     (named&&fingerprintQ(removeName(s.toLowerCase().replace(/\?$/,''),site)||s)===target)))
    if(i<0)continue
    const text=p.lines[i+1]
    if(text&&text.length<1300&&!text.endsWith('?'))return {text:text.replace(/^answer:\s*/i,''),source:p.loc}
   }
  }
  if((named||!book.some(p=>!p.web))&&words.length&&words.every(w=>['contact','telephone','number','email','location','reach','support','touch'].includes(w))){
   const contact=docs.find(p=>/^\/contact(?:-us)?\/?$/i.test(p.path))||home
   const text=contact.lines.join('\n').replace(/(\.[a-z]{2,5})(?=[A-Z])/g,'$1 ')
    .replace(/(\b(?:day|hours?|minutes?|us|here|time|message|email))\.(?=\w[\w.+-]*@)/ig,'$1. ')
   const email=text.match(/[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@[a-z0-9.-]+\.[a-z]{2,}/i)?.[0]
   const phone=text.match(/\+\d{1,3}[\s()-]*\d[\d\s()-]{6,}\d/)?.[0]
   const answer=[]
   if(email&&!words.includes('telephone'))answer.push('Email — '+email)
   if(phone&&!words.includes('email'))answer.push('Phone — '+phone)
   if(answer.length&&!words.includes('location'))return {text:answer.join('\n'),source:contact.loc}
  }
  // Prefer the named course or product page over a generic terms page.
  if(words.includes('cost')&&(named||!book.some(p=>!p.web))){
   const required=words.filter(w=>!['cost','course','much','price','year','per','annual'].includes(w))
   if(required.length){
    const product=docs.find(p=>p!==home&&required.every(k=>terms(p.title.split('|')[0]).includes(k)))
    const amount=product?.lines.slice(0,8).find(s=>/[$£€₹¥]\s*\d/.test(s))
    if(amount)return {text:amount,source:product.loc}
   }
  }
  if(/\b(?:pass|passing|mark|score|percentage|minimum|earn|obtain)\b/.test(query)){
   const goal=words.filter(w=>!['pass','passing','mark','score','percentage','minimum','earn','obtain','need','required'].includes(w))
   const i=home.lines.findIndex((s,j)=>goal.length&&s.endsWith('?')&&goal.every(w=>terms(s).includes(w))&&
    /\d+\s*%/.test(home.lines[j+1])&&/\b(?:score|pass|minimum|at least)\b/i.test(home.lines[j+1]))
   if(i>=0)return {text:home.lines[i+1],source:home.loc}
  }
  const implicit=!named&&sites.length===1&&!book.some(p=>!p.web)&&words.includes('feature')
  if(words.includes('course')&&words.every(k=>['course','offered','available','offer','self','paced','list','platform','website','cost','much','free','paid'].includes(k))){
   const catalog=docs.find(p=>/^\/courses?\/?$/i.test(p.path))
   const groups=new Map()
   if(catalog){
    for(const [i,line] of catalog.lines.entries()){
     if(!/^(?:start the course|view course|open the course|try \d+ (?:lessons?|topics?) free|enrol now)$/i.test(line)||i<4)continue
     const title=catalog.lines[i-3],tag=catalog.lines[i-4]
     if(!title||title.length>80||title.endsWith('.')||/coming soon/i.test(tag))continue
     const amount=tag.match(/[$₹£€]\s*[\d,.]+(?:\/year)?/)?.[0]
     const type=amount?'Paid':/^free/i.test(tag)?'Free':'Other'
     if((words.includes('paid')&&type!=='Paid')||(words.includes('free')&&type!=='Free'))continue
     if(!groups.has(type))groups.set(type,[])
     groups.get(type).push(title+(amount?' ('+amount+')':''))
    }
    if(groups.size)return {text:[...groups].map(([k,v])=>k+' courses — '+uniq(v).join(', ')+'.').join('\n\n'),source:catalog.loc}
   }
  }
  if(details.length&&/\b(?:features?|capabilities|what (?:does|is)|which tools|overview|tell me about)\b/i.test(query)){
   const product=docs.find(p=>p!==home&&compact(p.title.split(/[|:–—]/)[0])===compact(details.join(' ')))
   const description=product?.lines.slice(0,9).find(s=>s.length>60&&/[.!]$/.test(s)&&!/©|copyright|terms of use/i.test(s))
   if(description)return {text:product.title.split(/[|:–—]/)[0].trim()+' — '+description,source:product.loc}
  }
  const fact=/\b(?:when|where|why|how (?:much|many|long|often)|what (?:time|day|date|year)|who (?:is|was|founded|runs)|is .+ (?:open|closed))\b/i.test(q)
  if(details.length||fact||(!named&&!role&&!implicit)){
   if(named&&site.slug.length>=4&&query&&sites.length===1&&removeName(query,site)===undefined&&
      !book.some(p=>!p.web)&&terms(query).length)return answer(query,rank)
   return
  }
  if(!named&&!/\b(tools?|features?|services?|offer|available|capabilities)\b/i.test(query))return
  const section=/^(?:what (?:we|you) (?:offer|get|can do|can build)|(?:our |main |key |core |product )?(?:features|capabilities|products|services|solutions|offerings|tools)|everything in one place|explore our (?:features|products|tools)|pick a tool|how it works)[.?:!]?$/i
  const stopSection=/^(?:faq|questions|contact|popular |testimonials|pricing|about us|learn more about|copyright|news|why choose|sign up|use cases|reviews|partners|how it works|before you)/i
  const heading=s=>s&&s.length<=60&&s.split(' ').length<=9&&!/[.?!]$/.test(s)&&
   !/^(?:open|start|explore|try|browse|register|sign |read |view |create a |new |free |get |see |watch |go to|learn more|find out|needs? |no api|skip |back |submit|contact|available )/i.test(s)&&
   !/[a-z][A-Z][a-z].*[a-z][A-Z]|©|[₹$€£]|@|^https?:|(?:Open|Download|Start|Get started)$/.test(s)
  const description=s=>s&&s.length>=32&&s.length<=450&&s.split(/\s+/).length>=6&&
   !/(?:@|©|[a-z](?:Open|Start|Explore|Download|Buy|Register|Create)[A-Z ]|^https?:|^skip to |^sign in|^all rights|^we use cookies|^terms of )/i.test(s)&&
   !s.endsWith('?')
  function cards(p){
   const i=p.lines.findIndex(s=>section.test(s)||/^(?:start practising|start practicing|practice activities)$/i.test(s))
   const result=[]
   if(i<0)return result
   for(let n=i+1;n<Math.min(p.lines.length-1,i+40);n++){
    const title=p.lines[n],body=p.lines[n+1]
    if(stopSection.test(title)||section.test(title)||result.some(x=>x.title===title))break
    if(!heading(title)||!description(body)||section.test(body))continue
    if(!/[.!]$/.test(body)&&body.split(' ').length<8)continue
    if(title.length>38&&/[a-z][A-Z]/.test(title))continue
    result.push({title,body})
    n++
    if(result.length>=7)break
   }
   return result
  }
  function format({title,body}){
   const actor=audience(title)
   if(/^(faculty|student|researcher|teacher|professional)$/.test(actor)&&
      /^(create|build|compare|write|map|practice|practise|learn|find|manage|explore|track|use|check|make|turn|generate|design|test|analyse|analyze|review|prepare|run|upload)\b/i.test(body)){
    const plural=actor==='faculty'?'Faculty':actor[0].toUpperCase()+actor.slice(1)+'s'
    return plural+' can '+body[0].toLowerCase()+body.slice(1).replace(/\byour\b/gi,'their').replace(/\byou\b/gi,'they')
   }
   if(title.toLowerCase()==='courses'&&/^self[- ]paced courses with /i.test(body))return body.replace(/^self[- ]paced courses with /i,'The courses include ').replace(/\btry-it tools\b/ig,'interactive tools')
   if(/^for institutions$/i.test(title)&&/\byour department\b/i.test(body))return 'Institutions can use '+body[0].toLowerCase()+body.slice(1).replace('your department','their departments').replace('your own','their own')
   return title+' — '+body
  }
  const main=cards(home)
  // Some sites put an additional audience in a separate callout after the FAQ.
  const institution=home.lines.findIndex(s=>/^(?:bring .+ to your|for (?:your )?|tools for (?:your )?)\s*institutions?$/i.test(s))
  if(institution>=0&&description(home.lines[institution+1])&&!main.some(c=>/institutions?/i.test(c.title))){
   main.push({title:'For institutions',body:home.lines[institution+1]})
  }
  if(role){
   const primary=main.find(c=>terms(audience(c.title)).includes(role))
   const detail=docs.find(p=>p!==home&&p.path.split('/').filter(Boolean).length===1&&
    terms(audience(p.title.split('|')[0])).includes(role)&&!/\bcourses?\b/i.test(p.title.split('|')[0]))
   const group=detail?cards(detail):[]
   if(primary||group.length){
    const parts=[]
    if(primary)parts.push({text:format(primary),source:home.loc})
    if(group.length&&(!primary||!brief))parts.push({text:group.map(format).join('\n\n'),source:detail.loc})
    if(parts.length)return combine(parts)
   }
  }
  if(!named&&!implicit)return
  const intro=home.lines.slice(0,10).filter(s=>description(s)&&!section.test(s)&&!s.match(/©|\b(?:policy|copyright|privacy|terms of use|log in)\b/i))
   .sort((a,b)=>Number(b.length>55)-Number(a.length>55))[0]
  const featurePage=main.length?home:docs.find(p=>/^\/(?:features|overview|products|solutions)\/?$/.test(p.path))||home
  const list=main.length?main:cards(featurePage)
  const text=[]
  if(intro){
   const title=site.name
   const sentence=/^(?:self[- ]paced |online |free |interactive |digital |personalized |ai[- ]powered )/i.test(intro)&&!/\b(is|are|lets|offers|helps|provides)\b/i.test(intro)?
    title+' offers '+intro.replace(/^[A-Z](?=[a-z])/,s=>s.toLowerCase()):intro
   text.push(sentence)
  }
  const summary=text[0]
  if(list.some(c=>/^courses$/i.test(c.title))&&intro&&/\bcourses\b/i.test(intro)&&
     /\btools\b/i.test(intro)&&/teaching (?:and|&) learning/i.test(home.title)){
   const type=/self[- ]paced courses/i.test(intro)?'self-paced ':''
   const users=list.some(c=>/^researchers?$/i.test(c.title))?'teaching, learning and research':'teaching and learning'
   text[0]=site.name+' offers '+type+'courses and tools for '+users+'.'
  }
  for(const card of list){
   if(brief&&text.length>=2)break
   if(card.body===intro)continue
   text.push(format(card))
  }
  if(brief&&summary)return {text:summary,source:home.loc}
  if(featurePage!==home&&summary&&text.length>1)return combine([{text:summary,source:home.loc},{text:text.slice(1).join('\n\n'),source:featurePage.loc}])
  if(text.length)return {text:text.join('\n\n'),source:intro?home.loc:featurePage.loc}
 }

 function combine(parts){
  const valid=parts.filter(p=>p.source)
  if(!valid.length)return missing()
  const locations=uniq(valid.map(p=>p.source))
  const text=uniq(parts.map(p=>p.text)).join('\n\n')
  if(locations.length===1)return {text,source:locations[0]}
  const display=parts.map((p,i)=>p.text+' ['+(i+1)+']').join('\n\n')
  return {text,display,source:locations.map((s,i)=>'['+(i+1)+'] '+s).join('\n')}
 }
 function compose(hits,keys,focus,brief,overview,broad,multiple){
  // Reserve candidates for both kinds of evidence, even on large websites.
  const candidates=[],perSource=new Map()
  for(const web of [false,true]){
   let n=0
   for(const {p,score} of hits){
    if(Boolean(p.web)!==web)continue
    const source=sourceName(p.loc),prior=perSource.get(source)||0
    if(prior>=5)continue
    const lines=p.t.split(/(?<=[.!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean)
    const matches=lines.map(s=>{
     const words=new Set(terms(s))
     return keys.filter(k=>words.has(k))
    })
    const titleWords=new Set(terms(p.title||''))
    const titleFocus=focus.every(k=>titleWords.has(k))
    const titleOnly=titleFocus&&!matches.some(words=>words.length)
    let added=false
    for(const [i,line] of lines.entries()){
     if(line.length<2||/^(?:figure|contents) \d|^(?:home|sign in|log in|read more|learn more|menu|skip to content|cookie settings)$/i.test(line))continue
     if(!overview&&!titleOnly&&!matches[i].length)continue
     if(!overview&&!focus.every(k=>matches[i].includes(k)||titleWords.has(k)))continue
     if(titleFocus&&!titleOnly&&!matches[i].length)continue
     if(overview&&added)break
     if(titleOnly&&i>2)break
     const definition=/\b(?:is|are|means|refers to|defined as|describes)\b/i.test(line.slice(0,90))
     const rank=overview?1:scoreTerms(matches[i])*(definition?1.12:1)+score*.2
     // A heading, FAQ question or first sentence often introduces a list
     // or a condition that does not repeat the original search phrase.
     const block=[line]
     const sectionStart=focus.some(k=>/^\d+$/.test(k))&&request.test(line)
     const shortIntro=broad&&i===0&&lines.length<=4&&p.t.length<=450&&keys.length===focus.length&&
      !lines.some(s=>/\d|[$€₹£]|@/.test(s))
     for(let j=i+1;j<lines.length&&j<=i+3;j++){
      const next=lines[j],last=lines[j-1]
      if((matches[j].length&&!/[?:]$/.test(last))||/\?$/.test(next))break
      if(sectionStart&&request.test(next))break
      if(brief&&/[.!]$/.test(last))break
      if(!overview&&!shortIntro&&!sectionStart&&/[.!]$/.test(last)&&!/^(it|this|that|these|those|they|you|each|members?|adults?|children|students?|applicants?|participants?|there|also|however|for example|in addition|to apply|to join|only|including|additional|exceptions?|valid|available|bring|visit|register|apply|the (?:cost|fee|price|service|program|pass|plan))\b/i.test(next))break
      if(block.join(' ').length+next.length>650)break
      block.push(next)
     }
     if((line.endsWith('?')||line.endsWith(':'))&&block.length===1)continue
     const matched=uniq(matches.slice(i,i+block.length).flat().concat(keys.filter(k=>titleWords.has(k))))
     candidates.push({p,i,web,block,rank,source,matched})
     added=true
    }
    if(added)perSource.set(source,prior+1)
    if(added&&++n===24)break
   }
  }
  const limit=brief?1:8,selected=[],covered=new Set(),seen=new Set(),used=new Map()
  const requested=keys.filter(k=>aspects.has(k))
  const addressesRequest=c=>c.matched.some(k=>requested.includes(k))
  const targeted=multiple
  let length=0
  // Favor facts that answer another part of the question or add a new source.
  // Never add an unmatched page merely to represent a source type.
  while(candidates.length&&selected.length<limit){
   let best=-1,maximum=-Infinity
   for(const [i,c] of candidates.entries()){
    const prior=used.get(c.source)||0
    if(prior>=3||(targeted&&!addressesRequest(c)))continue
    const extra=scoreTerms(c.matched.filter(k=>!covered.has(k)))
    const anotherKind=selected.length&&!selected.some(x=>x.web===c.web)
    const score=(c.rank+extra)*(anotherKind?1.6:1)/(1+prior*.65)
    if(score>maximum){best=i;maximum=score}
   }
   if(best<0)break
   const [c]=candidates.splice(best,1)
   const lines=[]
   for(const s of c.block){
    const key=fingerprint(s)
    if(!key||seen.has(key))continue
    if(length+s.length>2700)break
    lines.push(s);seen.add(key);length+=s.length
   }
   if(!lines.length)continue
   selected.push({...c,lines})
   c.matched.forEach(k=>covered.add(k))
   used.set(c.source,(used.get(c.source)||0)+1)
  }
  if(!selected.length)return {text:'I couldn’t find an answer in my saved sources. Try a more specific topic.'}

  // Keep related sentences together in reading order. Only the displayed
  // reply has reference numbers, so the voice never reads filenames or URLs.
  const locations=uniq(selected.map(c=>c.p.loc))
  const paragraphs=locations.map(loc=>selected.filter(c=>c.p.loc===loc)
   .sort((a,b)=>a.p.index-b.p.index||a.i-b.i).flatMap(c=>c.lines).join(' '))
  const text=paragraphs.join('\n\n')
  if(locations.length===1)return {text,source:locations[0]}
  const display=paragraphs.map((s,i)=>s+' ['+(i+1)+']').join('\n\n')
  return {text,display,source:locations.map((s,i)=>'['+(i+1)+'] '+s).join('\n')}
 }

 // A specific question needs evidence in the same sentence, table row or
 // question/answer pair. Never answer from an arbitrary passage on the page.
 const day=/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekday|weekend)s?\b/ig
 const time=/\b(?:noon|midnight|dawn|dusk|morning|evening|afternoon|daily|every|weekly|monthly|annually|\d{1,2}(?:\s*[ap]\.?m\b|:\d\d)|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?))\b/i
 const date=/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|(?:1\d|20|21)\d\d|today|tomorrow|yesterday|\d{1,2}[-/]\d{1,2})\b/i
 const quantity=/\d|\b(?:zero|none|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|\w+ty|hundred|thousand|million|billion)\b/i
 const price=/[$£€₹¥]\s*\d|\b(?:free|complimentary|no charge|no fee|no cost|dollars?|rupees?|usd|gbp|eur|inr|rs\.?)\b/i
 const events=new Set(['open','close','found','birth','start','build','kill','lead','apply'])
 function facts(s,words){
  const evidence=new Set(words)
  if(price.test(s))evidence.add('cost')
  if(time.test(s)||s.match(day))evidence.add('time')
  if(date.test(s)||s.match(day))evidence.add('date')
  if(/\b(?:by|until|before|due|expires?|end[sd]?|clos(?:es|ing))\b/i.test(s)&&evidence.has('date'))evidence.add('deadline')
  if(/\b(?:available for|must be|can (?:join|apply)|restricted to|may (?:join|apply)|qualif\w+|only for)\b/i.test(s))evidence.add('eligible')
  if(/\b(?:street|road|lane|avenue|boulevard|floor|suite|situated|based at|headquartered|at \d+|located)\b/i.test(s))evidence.add('location')
  if(/\S+@\S+\.\S+/.test(s))evidence.add('email')
  if(/\+?\d[\d\s().-]{6,}\d/.test(s))evidence.add('telephone')
  if(evidence.has('email')||evidence.has('telephone'))evidence.add('contact')
  return evidence
 }
 function splitLines(text){
  return text.split(/\n+|(?<=[.!?][”’"']?)\s+(?![a-z]\.)/u)
   .map(s=>s.trim()).filter(Boolean)
 }
 function direct(q,keys,subject,requested,rank){
  const days=terms((q.match(day)||[]).join(' '))
  const constraints=subject.filter(k=>!events.has(k)&&!days.includes(k))
  const askTime=/\b(?:when|what time|what date|what year|what day|how long|how often)\b/.test(q)
  const askCount=/\bhow many\b/.test(q)
  const identity=/\bwho (?:is|was|were|are)\b/.test(q)
  const isHours=/\b(open|close|closing|opening|hours?|timings?)\b/.test(q)
  const candidates=[],seen=new Set()
  const intent=subject.filter(k=>events.has(k))
  const topic=constraints.length?constraints:subject
  const lookingFor=topic.filter(k=>idf.has(k))
  const allowPartial=Boolean(rank)&&constraints.length>1&&requested.length===0&&
   !/\b(?:which|what|is|does|can|do|are)\b/.test(q)
  if(constraints.length&&!lookingFor.length)return missing()
  const explicitNumbers=subject.filter(k=>/^\d+$/.test(k))
  const add=(p,line,context='',label='')=>{
   if(!line||/^(?:read more|more|learn more|menu|contents|sign in|home|next|back|skip to content)$/i.test(line))return
   const raw=context?context+' '+line:line
   const body=terms(raw),bodyWords=new Set(body)
   // Do not use a page title to fill in a missing qualifier on a different
   // product in the body, e.g. "student pass" on a "visitor pass" page.
   const hasSubject=constraints.some(k=>bodyWords.has(k))
   if(!hasSubject&&constraints.length&&requested.includes('cost')&&
      !/^(?:(?:the |our |its )?(?:cost|fee|tuition|price|rate|charge|admission|pricing)|it (?:costs|is)|[$£₹€¥]\s*\d|free\b)/i.test(raw))return
   const words=new Set(hasSubject?bodyWords:[...bodyWords,...terms(label)])
   // An organization or venue can be implicit in an answer in its own
   // paragraph. Product names, plans, dates and other qualifiers must match.
   for(const k of constraints){
    if(/^(school|college|university|organization|company|museum|campus|office|hospital)$/.test(k)&&
       p.tf.has(k)&&constraints.some(t=>t!==k&&bodyWords.has(t)))words.add(k)
   }
   if(constraints.includes('discount')&&/\bfree\b/i.test(raw))words.add('discount')
   if(!days.every(k=>words.has(k))||!explicitNumbers.every(k=>words.has(k)))return
   if(identity&&constraints.some(k=>k==='father'||k==='mother')&&/\b(?:conceived|begot|gave birth to|son of|daughter of)\b/i.test(raw)){
    if(/\b(?:conceived|begot|son of|daughter of)\b/i.test(raw))words.add('father')
    if(/\b(?:gave birth to|son of|daughter of)\b/i.test(raw))words.add('mother')
   }
   const missingTerms=constraints.filter(k=>!words.has(k))
   if(missingTerms.length&&(!allowPartial||missingTerms.length>1||missingTerms.some(k=>!idf.has(k))))return
   const evidence=facts(line,words)
   // Require the requested detail even if the page title matches exactly.
   if(askTime&&!time.test(line)&&!date.test(line)&&!line.match(day)&&!/\b(?:after|before|during|since|until|ago)\b/i.test(line))return
   if(askCount&&!quantity.test(line))return
   if(requested.includes('deadline')&&(!evidence.has('deadline')||!(date.test(line)||line.match(day)||time.test(line)||/\bno deadline\b/i.test(line))))return
   if(requested.includes('cost')&&!(price.test(line)||quantity.test(line)&&evidence.has('cost')||/\b(?:costs? vary|pricing varies|price on request|not (?:listed|published|available))\b/i.test(line)))return
   if(requested.includes('apply')&&!evidence.has('apply')&&!/\b(?:fill|submit|send|register|complete|sign up|enrol|enroll|bring|visit|download)\b/i.test(line))return
   if(q.startsWith('why ')&&!/\b(?:because|due to|to allow|to avoid|to prevent|owing to|reason|as a result|for (?:a |the )?\w+|since|so that|therefore)\b/i.test(raw))return
   if(requested.includes('date')&&!evidence.has('date'))return
   if(requested.includes('time')&&!time.test(line)&&!line.match(day)&&!date.test(line))return
   if(requested.includes('email')&&!/\S+@\S+\.\S+/.test(line))return
   if(requested.includes('telephone')&&!/\+?\d[\d\s().-]{6,}\d/.test(line))return
   if(requested.includes('location')&&!evidence.has('location')&&!/\b(?:in|near|at|beside|next to|opposite|inside|outside|on)\s+[A-Z\d]/.test(line))return
   if(requested.some(k=>['refund','telephone','email','contact','benefit','eligible'].includes(k)&&!evidence.has(k)))return
   if(requested.length&&!requested.some(k=>evidence.has(k))&&!rank)return
   if(intent.some(k=>!words.has(k)&&!(isHours&&evidence.has('time')&&(days.length||!words.has(k==='open'?'close':'open'))))&&!rank)return
   if(isHours&&!days.length&&!bodyWords.has('time')&&!time.test(line)&&!bodyWords.has('open')&&!bodyWords.has('close'))return
   if(/\bwhat time\b/.test(q)&&!time.test(line))return
   if(!context&&line.endsWith('?'))return
   if(q.startsWith('who ')&&intent.length&&constraints.length){
    // "Built the temple near the park" is not evidence of who built the park.
    const object=body.findIndex(k=>constraints.includes(k))
    const verb=body.findIndex(k=>intent.includes(k))
    if(verb>=0&&object>=0&&Math.abs(verb-object)>5&&
       !body.some((k,i)=>intent.includes(k)&&body.slice(i+1,i+4).some(t=>constraints.includes(t))))return
   }
   const covered=keys.filter(k=>evidence.has(k))
   const matches=keys.filter(k=>bodyWords.has(k))
   if(!matches.length&&!context&&!requested.some(k=>evidence.has(k))&&!words.has('time'))return
   if(!covered.length)return
   const head=body.slice(0,3)
   const near=body.map((k,i)=>topic.includes(k)?i:-1).filter(i=>i>=0)
   const compact=near.length>=2&&near[1]-near[0]<=3
   const role=identity&&/\b(?:is|was|called|named|prophet|leader|founder|servant|teacher|son of|king|priest|daughter of)\b/i.test(line)
   const exact=constraints.every(k=>words.has(k))
   const score=scoreTerms(matches)+covered.length*2+Number(compact)*2+
    Number(topic.some(k=>head.includes(k)))+Number(role)*4+Number(exact)*3+
    Number(Boolean(context))*1.5-Math.min(line.length/220,2)
   const answerText=context?line.replace(/^(?:A(?:nswer)?\s*[:.]\s*)/i,''):line
   const key=fingerprint(raw)
   if(!key||seen.has(key))return
   seen.add(key)
   candidates.push({p,score,exact,covered,answerText,context,raw,label,hasSubject})
  }
  for(const p of pages){
   if(lookingFor.length&&!lookingFor.some(k=>p.tf.has(k)))continue
   if(!explicitNumbers.every(k=>p.tf.has(k)))continue
   const lines=splitLines(p.t)
   const title=(p.title||'').trim()
   for(const [i,s] of lines.entries()){
    if(/[?:]$/.test(s)&&s.length<=175&&!/[“”]/.test(s)){
     if(lines[i+1]&&!/[?:]$/.test(lines[i+1]))add(p,lines[i+1],s,title)
     continue
    }
    if(i&&/[?:]$/.test(lines[i-1])&&lines[i-1].length<=175&&!/[“”]/.test(lines[i-1]))continue
    const heading=i>0&&lines[i-1].length<=80&&!/[.!?”’"]$/.test(lines[i-1])&&/^\p{L}/u.test(lines[i-1])
    const label=heading?lines[i-1]+' '+title:title
    const clean=s.replace(/^.*?\b[A-Z]{2,8} \[Online\] .{0,120}? \d{1,3} (?=\p{Lu})/u,'')
    const subheading=clean.match(/^(\p{Lu}[\p{L}’ -]{4,70}) \d+ (?:And|Then|Now|But|So|The|When|For)\b/u)
    if(subheading)add(p,subheading[1],'',label)
    let excerpt=clean.replace(/,?\s+\d+ (?:saying|and saying):\s*“.*$/i,'.')
    if(/^(?:\d+ )?(?:these are those|they were|he was|she was|it is|it costs)\b/i.test(excerpt)){
     const previous=pages[p.index-1]
     const before=lines[i-1]||(previous?.loc===p.loc&&splitLines(previous.t).at(-1))
     if(before&&before.length<350&&topic.some(k=>terms(before).includes(k)))excerpt=before+' '+excerpt
     else if(/^These are [A-Z]/.test(lines[i+1]||''))excerpt+=' '+lines[i+1]
    }
    add(p,excerpt,'',label)
   }
  }
  if(!candidates.length)return missing()
  candidates.sort((a,b)=>b.score-a.score)
  const exact=candidates.filter(c=>c.exact)
  const pool=(exact.length?exact:candidates).slice(0,40)
  const best=pool[0]
  if(!rank)return best.exact?{text:best.answerText,source:best.p.loc}:missing()
  const texts=pool.map(c=>(c.label&&!c.hasSubject?c.label.slice(0,180)+'. ':'')+c.raw.slice(0,1300))
  return Promise.resolve().then(()=>rank(q,texts)).then(async scores=>{
   if(!Array.isArray(scores)||scores.length!==pool.length||!scores.every(Number.isFinite))throw Error('Invalid relevance scores')
   const scored=pool.map((c,i)=>({...c,model:scores[i],value:scores[i]+Math.min(1.5,c.score/16)}))
   scored.sort((a,b)=>b.value-a.value)
   if(/^(?:who|where|when|which|why|how (?:many|much|long)|what (?:is|are|was|were|time|date|year|day))\b/.test(q)){
    const finalists=scored.slice(0,7)
    const confidence=await rank(q+'?',finalists.map(c=>c.answerText.slice(0,1300)),true)
    finalists.forEach((c,i)=>{
     c.confidence=confidence[i]
     c.value+=Math.max(-10,Math.min(10,confidence[i]))*.75
     if(intent.length&&intent.every(k=>c.covered.includes(k)))c.value+=3.5
     if(!days.length&&isHours&&c.answerText.match(day))c.value-=2
    })
    scored.length=finalists.length
    scored.sort((a,b)=>b.value-a.value)
   }
   const top=scored[0]
   const explicit=top.exact&&keys.every(k=>top.covered.includes(k))
   if(top.exact&&requested.some(k=>k==='telephone'||k==='email'||k==='contact')&&
      /(?:\S+@\S+\.\S+|\+?\d[\d\s().-]{6,}\d)/.test(top.answerText))return {text:top.answerText,source:top.p.loc}
   if(top.confidence<0&&!top.context&&!(explicit&&requested.length&&top.model>=-5))return missing()
   if(!top.exact&&top.confidence!==undefined&&top.confidence<2)return missing()
   if(top.model<(top.exact?(explicit?-5:1):6)&&!(top.confidence>1&&top.exact))return missing()
   if(requested.includes('cost')){
    // Compare only identical claims with different amounts. Avoid conflating
    // different tiers, durations, dates, currencies or conditions.
    const pattern=s=>fingerprint(s.replace(/[$€£₹¥]\s*\d[\d,.]*/g,m=>m[0]+'#'))
    const other=scored.find(c=>c!==top&&c.exact&&c.p.loc!==top.p.loc&&
     pattern(top.answerText)===pattern(c.answerText)&&fingerprint(top.answerText)!==fingerprint(c.answerText))
    if(other){
     const result=combine([top,other].map(c=>({text:c.answerText,source:c.p.loc})))
     const note='The saved sources give different prices.\n\n'
     return {...result,text:note+result.text,display:note+result.display}
    }
   }
   return {text:top.answerText,source:top.p.loc}
  }).catch(err=>{
   console.error('Could not rank matches:',err.message)
   return {text:'I couldn’t check the match against your question. Please restart the avatar or creator.'}
  })
 }

 // Join chunks in source order, keeping page offsets for citations. The player
 // warms this index while loading the window, ahead of the first question.
 const titles = 'Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|[12] Samuel|[12] Kings|[12] Chronicles|Ezra|Nehemiah|Esther|Job|Psalms?|Proverbs|Ecclesiastes|Song of Solomon|Song of Songs|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|[123] John|John|Acts|Romans|[12] Corinthians|Galatians|Ephesians|Philippians|Colossians|[12] Thessalonians|[12] Timothy|Titus|Philemon|Hebrews|James|[12] Peter|Jude|Revelation|Tobit|Judith|Wisdom|Sirach|Baruch|[12] Maccabees|Chapter|Section|Article|Lesson|Part'
 const request=new RegExp('\\b('+titles+'|ps\\.?)\\s+(?:chapter\\s+)?(\\d{1,4})\\b','i')
 const heading=new RegExp('\\b('+titles+')\\s+(\\d{1,4})\\b(?!:\\d)(?:\\s+([A-Z]{2,8})\\s+\\[Online\\])?','gi')
 const canonical=s=>s.toLowerCase().replace(/^(psalms|ps\.?)$/,'psalm')
 let sections
 answer.warm=()=>{sections??=indexSections()}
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
  // A short spoken "read Psalm" can sound like "red-sum". Only attempt
  // a numbered reference. If it isn't indexed, normal search keeps the original.
  q=q.replace(/^(?:please\s+)?red[- ]?s[ou]m\s+(?=\d{1,3}(?:[.!?]?$|\s+verses?\b|:))/i,'Psalm ')
  const ref=request.exec(q)
  if(!ref)return
  const tail=q.slice(ref.index+ref[0].length)
  const range=tail.match(/^\s*(?::|[,;\s]*\b(?:verses?|versus|vv?\.?)\s*)\s*(\d+)(?:\s*(?:[-–—]|to|through)\s*(\d+))?/i)
  // Explanations can come from multiple sources, including a separate guide.
  if(!range&&/\b(explain|summary|summari[sz]e|overview|meaning|mean|interpret|briefly|why|who)\b/i.test(q))return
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
 return answer
}

if(typeof module==='object'&&module.exports)module.exports=createAvatarAnswer(require('./book.json'))
else window.createAvatarAnswer=createAvatarAnswer
