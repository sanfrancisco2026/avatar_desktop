import {records,count,groups,group,download,pack,srcOf} from './core/library.mjs'
import {chunks,websiteEntries,extract} from './core/content.mjs'
import {unlock} from './core/player.mjs'

export function editor({$,el,btn,guard,toast,mic,ask,addReply,stage,play,stop,interrupt,select,demo}){
 let draft,busy=false,listening=false,testId=0
 function load(a){
  interrupt()
  draft=a?{...a}:{name:'',voice:'kristin',speed:1,portrait:demo.portrait,book:[]}
  $('editor-title').textContent=a?'Edit avatar':'Create an avatar'
  for(const k of ['name','voice','speed'])$(k).value=draft[k]
  $('speed-value').value=draft.speed+'×'
  for(const k of ['url','paste','trial-question'])$(k).value=''
  $('test-status').textContent=''
  $('trial-reply').replaceChildren()
  document.querySelector('.edit-scroll').scrollTop=0
  choose('files');update()
  if(document.body.dataset.page==='create')stage(draft)
 }
 function update(){
  ++testId
  $('count').textContent=count(draft.book)
  $('test-area').hidden=!draft.book.length
  $('trial-reply').replaceChildren()
  const list=$('documents');list.replaceChildren()
  for(const name of groups(draft.book)){
   const row=el('div','','doc')
   row.innerHTML=icon('file')
   row.append(el('span',name),btn('Remove '+name,'x',()=>{
    if(busy)return
    interrupt()
    draft.book=draft.book.filter(item=>group(item)!==name)
    update()
   },'round',true))
   list.append(row)
  }
 }
 function choose(tab){
  document.querySelectorAll('[data-source]').forEach(button=>{
   const on=button.dataset.source===tab
   button.setAttribute('aria-pressed',String(on))
   $(button.dataset.source).hidden=!on
  })
 }
 function operation(message,fn){
  return guard(async(...args)=>{
   if(busy)return
   busy=true
   const form=$('create')
   form.inert=true;form.setAttribute('aria-busy','true')
   $('editor-title').textContent=message
   try{await fn(...args)}
   finally{
    busy=false;form.inert=false;form.removeAttribute('aria-busy')
    $('editor-title').textContent=draft.id?'Edit avatar':'Create an avatar'
   }
  })
 }
 function add(entries,replacePages=false){
  if(!entries.length)throw Error('Add some readable text.')
  const replace=new Set(replacePages?entries.map(p=>p.loc):[])
  const book=draft.book.filter(p=>!p.web||!replace.has(p.loc)).concat(entries)
  pack({...draft,name:'Draft',book})
  draft.book=book
  update()
  $('documents').scrollIntoView({block:'nearest'})
 }
 const files=operation('Reading files…',async list=>{
  const entries=[]
  for(const file of list)entries.push(...await extract(file))
  add(entries)
 })
 for(const tab of document.querySelectorAll('[data-source]'))tab.onclick=()=>choose(tab.dataset.source)
 $('drop').onclick=()=>$('docs').click()
 $('docs').onchange=e=>{const list=Array.from(e.target.files);e.target.value='';files(list)}
 $('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
 $('drop').ondragleave=()=>$('drop').classList.remove('over')
 $('drop').ondrop=e=>{e.preventDefault();$('drop').ondragleave();files(Array.from(e.dataTransfer.files))}
 $('add-text').onclick=guard(()=>{
  const names=groups(draft.book)
  let n=1
  while(names.includes('Note '+n))n++
  add(chunks($('paste').value,'Note '+n))
  $('paste').value=''
 })
 $('import-site').onclick=operation('Saving website…',async()=>{
  const url=$('url').value.trim(),limit=Number($('limit').value)
  if(!/^https?:\/\//i.test(url))throw Error('Enter a public URL beginning with https:// or http://.')
  if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Use the local launcher to import a URL or add a saved HTML file.')
  let data
  try{
   const r=await fetch('./_capture',{method:'POST',headers:{'Content-Type':'application/json','X-Avatar-Import':'website'},body:JSON.stringify({url,limit})})
   data=await r.json()
  }catch{throw Error('Start the local launcher and check your connection to import a website.')}
  if(data.error)throw Error(data.error)
  add(websiteEntries(data.pages),true)
  toast('Saved '+data.pages.length+' page(s). '+data.skipped+' skipped.'+(data.limited?' Page or size limit reached.':''))
  $('url').value=''
 })
 $('save-portrait').onclick=()=>{
  if(busy)return
  const link=document.createElement('a')
  link.href=srcOf(draft)
  link.download=(draft.name||'Portrait').replace(/[^\p{L}\p{N}_ -]/gu,'_')+'.png'
  link.click()
 }
 $('select-photo').onclick=()=>$('photo').click()
 $('photo').onchange=operation('Preparing portrait…',async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  const active=draft
  const {prepare}=await import('./core/prepare.mjs')
  const portrait=await prepare(file)
  if(active!==draft)return
  draft.portrait=portrait
  if(document.body.dataset.page==='create')stage(draft)
 })
 $('name').oninput=e=>{draft.name=e.target.value.trim();$('stage-name').textContent=draft.name||'New avatar'}
 $('voice').onchange=e=>{stop();draft.voice=e.target.value}
 $('speed').oninput=e=>{draft.speed=Number(e.target.value);$('speed-value').value=draft.speed+'×'}
 $('listen').onclick=guard(()=>listening?stop():play('Hello, I’m '+(draft.name||'your avatar')+'. How can I help you today?',draft,true))
 async function trial(question){
  if(!draft.book.length||!question.trim())return
  interrupt();unlock()
  const id=++testId
  $('trial-question').value=question
  $('trial-reply').textContent='Searching…'
  try{
   const result=await ask(draft,question.trim())
   if(id!==testId||document.body.dataset.page!=='create')return
   addReply($('trial-reply'),result,draft)
   $('trial-reply').scrollIntoView({block:'nearest'})
  }catch(err){if(id===testId)$('trial-reply').textContent=err.message}
 }
 mic('trial-mic','trial-question','test-status',trial,()=>!busy&&draft.book.length&&document.body.dataset.page==='create')
 $('test').onsubmit=e=>{e.preventDefault();trial($('trial-question').value)}
 $('clear').onclick=()=>load()
 $('export-draft').onclick=guard(()=>download(draft))
 $('save').onclick=operation('Saving…',async()=>{
  pack(draft)
  const saved={...draft,id:draft.id||crypto.randomUUID()}
  await records('put',saved)
  draft={...saved}
  select(saved)
  toast(saved.name+' saved on this device')
 })
 load()
 return {load,value:()=>draft,id:()=>draft.id,listening:on=>{
  listening=on
  $('listen').innerHTML=icon(on?'stop':'play')+(on?' Stop':' Listen')
 }}
}
