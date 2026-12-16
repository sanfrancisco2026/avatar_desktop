import * as lib from './core/library.mjs'
import * as player from './core/player.mjs'
import {engine} from './core/jobs.mjs'
import * as hearing from './core/hearing.mjs'
import {editor} from './editor.mjs'

const $=id=>document.getElementById(id)
const search=engine('search.js',true)
let current,demo,page,edit,muted=localStorage.muted==='true',turn=0,voiceTurn=0,activeBook,indexed,toastTimer
const mics=[]
function el(tag,text,cls){
 const node=document.createElement(tag)
 if(text)node.textContent=text
 if(cls)node.className=cls
 return node
}
function btn(label,glyph,action,cls='secondary',hide=false){
 const b=el('button','',cls)
 b.innerHTML=icon(glyph)
 if(!hide)b.append(document.createTextNode(label))
 b.title=label;b.setAttribute('aria-label',label)
 b.onclick=guard(action)
 return b
}
function toast(message){
 clearTimeout(toastTimer)
 $('toast').hidden=false;$('toast').textContent=message
 toastTimer=setTimeout(()=>$('toast').hidden=true,5200)
}
function guard(fn){
 return async(...args)=>{
  try{return await fn(...args)}
  catch(err){if(err.message!=='Canceled')toast(err.message||String(err))}
 }
}
function dialog(title,...content){
 $('dialog-title').textContent=title
 $('info').replaceChildren(...content)
 $('dialog').showModal()
}
function close(){$('dialog').close()}
function state(name=''){
 $('activity').textContent=name||(page==='create'?'Live preview':'Ready to chat')
 $('presence').classList.toggle('active',Boolean(name))
}
function stop(){
 voiceTurn++
 player.stop()
 $('stop').hidden=true
 edit?.listening(false)
 state()
}
function interrupt(){
 mics.forEach(m=>m.cancel())
 stop()
}
async function play(text,a=current){
 interrupt()
 const id=voiceTurn
 state('Preparing voice…')
 if(page==='talk')$('stop').hidden=false
 if(page==='create')edit.listening(true)
 try{await player.speak(text,a,()=>{if(id===voiceTurn)state('Speaking')})}
 catch(err){if(id===voiceTurn){console.warn(err);toast('Voice could not start. Try replaying the answer.')}}
 finally{if(id===voiceTurn)stop()}
}
function mic(button,input,status,submit,available){
 const b=$(button)
 const observer=new MutationObserver(()=>{
  if(b.dataset.state==='live')state('Listening')
  else if(b.dataset.state==='processing')state('Transcribing…')
  else if(['Listening','Transcribing…'].includes($('activity').textContent))state()
 })
 observer.observe(b,{attributes:true,attributeFilter:['data-state']})
 const m=window.attachQuestionMic({
  button:b,input:$(input),status:$(status),before(){interrupt();player.unlock();hearing.warm()},
  submit:guard(submit),available:()=>available()&&checkMic(),
  transcribe:hearing.transcribe,cancelMic:hearing.cancel
 })
 mics.push(m)
}
function checkMic(){
 if(crossOriginIsolated&&navigator.mediaDevices)return true
 toast('Voice input needs the local launcher and a compatible browser.');return false
}
function warmSearch(avatar){
 if(activeBook!==avatar.book){
  activeBook=avatar.book
  indexed=search.run('index',activeBook)
  indexed.catch(()=>{if(activeBook===avatar.book)activeBook=null})
 }
 return indexed
}
async function ask(avatar,question){
 if(avatar===demo){
  const text=lib.guideAnswer(question)
  if(text)return {text,source:'Avatar Studio guide'}
 }
 try{
  await warmSearch(avatar)
  if(activeBook!==avatar.book)throw Error('Canceled')
  return await search.run('ask',question)
 }catch(err){if(activeBook===avatar.book)activeBook=null;throw err}
}
function addReply(node,result,a){
 const text=el('div',result.display||result.text,'answer')
 const tools=el('div','','reply-tools')
 if(result.source){
  const d=el('details')
  d.append(el('summary','Sources'),el('div',result.source,'citation'))
  tools.append(d)
 }
 tools.append(btn('Replay','play',()=>play(result.text,a),'subtle'))
 node.replaceChildren(text,tools)
}
function quiet(value){
 localStorage.muted=String(muted=value)
 $('mute').setAttribute('aria-pressed',String(value))
 $('mute').title=value?'Unmute replies':'Mute replies'
 $('mute').setAttribute('aria-label',$('mute').title)
 if(value)stop()
}
async function send(value){
 const question=value.trim()
 if(!question||page!=='talk')return
 interrupt()
 if(!muted)player.unlock()
 const id=++turn
 for(const item of $('messages').querySelectorAll('.pending')){
  item.classList.remove('pending');item.textContent='Search interrupted.'
 }
 $('question').value=''
 $('welcome').hidden=true
 const thread=$('messages'),scroller=$('conversation')
 const user=el('div',question,'bubble mine')
 const reply=el('div','Looking through my sources…','bubble theirs pending')
 thread.append(user,reply)
 scroller.scrollTop=scroller.scrollHeight
 state('Searching…')
 try{
  const result=await ask(current,question)
  if(id!==turn)return
  reply.classList.remove('pending')
  addReply(reply,result,current)
  scroller.scrollTop=user.offsetTop-12
  state()
  if(!muted)await play(result.text)
 }catch(e){
  if(id===turn){reply.textContent='I couldn’t search this time. Please ask again.';state();throw e}
 }
}
function reset(){
 interrupt();turn++
 $('messages').replaceChildren()
 $('welcome').hidden=false
 $('question').value=$('mic-status').textContent=''
}
function showGreeting(){
 warmSearch(current)
 $('greet-name').textContent=current.name
 $('question').placeholder='Ask '+current.name+' anything…'
 $('source-label').textContent=lib.count(current.book)
 $('prompts').replaceChildren()
 const bible=current.book.some(item=>/Bible\.pdf/i.test(item.loc))
 $('greeting').textContent=current===demo?'Your guide to Avatar Studio. Ask me a question or try one of these.':'Ask me about '+lib.groups(current.book).slice(0,2).join(' and ').slice(0,105)+(lib.groups(current.book).length>2?' and more.':'.')
 const prompts=current===demo?lib.examples:bible?['Read Psalm 91','Who is Moses?','Read John 3:16']:[]
 prompts.forEach((text,i)=>{
  const b=btn(text,['sliders','cloud','mic'][i],()=>send(text),'prompt')
  b.insertAdjacentHTML('beforeend',icon('arrow'))
  $('prompts').append(b)
 })
}
function select(a,solo=false){
 current=a;localStorage.active=a.id
 reset();showGreeting();go(solo?'player':'talk')
}
function sourceList(){
 const list=el('div','','source-list')
 const docs=new Map()
 for(const p of current.book){
  const key=lib.group(p)
  if(!docs.has(key))docs.set(key,{pages:new Set(),n:0})
  const doc=docs.get(key);doc.n++;doc.pages.add(p.loc)
 }
 for(const [key,v] of docs){
  const row=el('details','','source-detail'),title=el('summary')
  title.append(el('strong',key),el('span',v.n.toLocaleString()+(v.n===1?' passage':' passages'),'muted'))
  row.append(title,el('p',[...v.pages].join('\n'),'small citation'))
  list.append(row)
 }
 dialog('Knowledge sources',list)
}
async function library(asDialog=false){
 const cards=asDialog?el('div','','switches'):$('cards')
 const avatars=[demo,...await lib.records('getAll')]
 cards.replaceChildren()
 for(const a of avatars){
  const img=el('img')
  img.alt='';img.src=lib.srcOf(a)
  if(asDialog){
   const b=el('button','','switch-row')
   b.append(img,el('strong',a.name),el('span',lib.count(a.book),'muted'))
   if(a.id===current.id)b.insertAdjacentHTML('beforeend',icon('check'))
   b.onclick=()=>{close();select(a)}
   cards.append(b);continue
  }
  const box=el('article'),thumb=el('div','','thumb'),buttons=el('div','','actions')
  thumb.append(img)
  buttons.append(btn('Chat','chat',()=>select(a),'primary'),btn('Open player','expand',()=>select(a,true),'round',true))
  if(a!==demo){
   buttons.append(btn('Edit','edit',()=>{edit.load(a);go('create')},'round',true),
    btn('Export .avatar','download',()=>lib.download(a),'round',true),
    btn('Delete','trash',()=>dialog('Delete '+a.name+'?',el('p','This removes the saved avatar from this browser. Export a copy first if you want to keep it.'),btn('Delete avatar','trash',async()=>{
     await lib.records('delete',a.id)
     if(a.id===current.id){current=demo;localStorage.active=demo.id;reset();showGreeting()}
     if(edit.id()===a.id)edit.load()
     close();await library()
    },'danger')),'round',true))
  }
  box.append(thumb,el('h2',a.name),el('p',(a===demo?'Studio guide':lib.count(a.book))+' · '+(a.voice==='joe'?'Joe':'Kristin')),buttons)
  cards.append(box)
 }
 if(asDialog)dialog('Switch avatar',cards,btn('Open avatar','folder',()=>{close();$('avatar-file').click()}))
}
function go(hash){
 if(location.hash==='#'+hash)render()
 else location.hash=hash
}
function stage(a){
 $('stage-name').textContent=a.name||'New avatar'
 player.showAvatar(a)
}
function render(){
 const hash=location.hash.slice(1),solo=hash==='player'
 const next=['create','library'].includes(hash)?hash:'talk'
 if(next!==page)interrupt()
 page=next;state()
 document.body.dataset.page=page
 document.body.classList.toggle('solo',solo)
 document.title='Avatar Studio · '+(solo?current.name:{talk:'Chat',create:'Creator',library:'Library'}[page])
 for(const link of document.querySelectorAll('[data-nav]'))link.setAttribute('aria-current',link.dataset.nav===page?'page':'false')
 $('workspace').hidden=page==='library'
 for(const k of ['library','talk','create'])$(k).hidden=k!==page
 $('focus').innerHTML=icon(solo?'shrink':'expand')
 $('focus').setAttribute('aria-label',$('focus').title=solo?'Exit player':'Player only')
 $('switch').disabled=page==='create'
 if(page==='library')guard(library)()
 else stage(page==='talk'?current:edit.value())
}
export async function start(installation,repair){
 ;[demo]=await Promise.all([lib.demo(),lib.connect()])
 const id=localStorage.active
 current=(id&&id!=='demo'&&await lib.records('get',id))||demo
 edit=editor({$,el,btn,guard,toast,mic,ask,addReply,stage,play,stop,interrupt,select,demo})
 quiet(muted);reset();showGreeting()
 mic('mic','question','mic-status',send,()=>page==='talk')
 $('ask').onsubmit=guard(e=>{e.preventDefault();return send($('question').value)})
 $('mute').onclick=()=>quiet(!muted)
 $('stop').onclick=stop
 $('new').onclick=reset
 $('sources').onclick=sourceList
 $('switch').onclick=guard(()=>library(true))
 $('focus').onclick=()=>go(location.hash==='#player'?'talk':'player')
 $('add-avatar').onclick=()=>{edit.load();go('create')}
 $('close-dialog').onclick=close
 // An updated service worker serves the next page load. Leave this tab's
 // conversation or draft intact and make the running version identifiable.
 const build='Build '+installation.version.slice(0,8)
 $('offline').title='Offline settings · '+build
 let updated=false
 navigator.serviceWorker.addEventListener('controllerchange',()=>{
  updated=true
  $('connect').textContent='Update ready'
  $('offline').title='Reload this tab to use the updated app'
  toast('Update ready. Reload this tab after finishing your chat or saving your work.')
 })
 $('offline').onclick=guard(async()=>{
  const stored=await navigator.storage.persisted?.()
  const input=el('select','','field'),label=el('label','English microphone engine')
  label.htmlFor=input.id='recognition'
  input.append(new Option('Vosk · fast','vosk'),new Option('Whisper Base · slower','whisper'))
  input.value=hearing.mode()
  input.onchange=()=>{interrupt();hearing.setMode(input.value)}
  dialog('Offline settings',label,input,el('p',Math.ceil(installation.total/1e6)+' MB of app files and models are saved in this browser. Once installed, chat works without the launcher. Export your avatars before clearing site data.'),
   el('p',stored?'This browser has granted persistent storage.':'Your browser may remove data if disk space runs low.','small muted'),
   el('p',updated?build+' · Reload this tab to use the new version.':build,'small muted'),
   btn('Request persistent storage','lock',async()=>{close();toast(await navigator.storage.persist?.()?'Storage protected.':'Your browser manages storage. Keep exported backups.')}), 
   btn('Reinstall app files','reset',()=>dialog('Reinstall app files?',el('p','Start the launcher first. This reloads the app and discards unsaved changes. Your library is preserved.'),btn('Reinstall','reset',repair))))
 })
 $('open').onclick=()=>$('avatar-file').click()
 $('avatar-file').onchange=guard(async e=>{
  const file=e.target.files[0];e.target.value=''
  if(!file)return
  const avatar=await lib.unpack(file)
  await lib.records('put',avatar)
  select(avatar)
  toast(avatar.name+' added to your library')
 })
 window.addEventListener('hashchange',render)
 window.addEventListener('pagehide',interrupt)
 window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!$('dialog').open){
   if(location.hash==='#player')go('talk')
   else stop()
  }
 })
 render()
}
