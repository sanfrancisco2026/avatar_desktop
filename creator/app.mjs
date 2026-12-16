import {prepare} from './prepare.mjs'
import {createVoicePicker} from './voice.mjs'
import {extract,chunks,websiteEntries} from './content.mjs'
const $=s=>document.querySelector(s),documents=[],api=window.creator
let portrait,busy=false,preview,previewContext,playing,detachPortrait
function stopPreview(){
 playing?.source.stop()
 playing=null
}
const mic=window.attachQuestionMic({
 button:$('#mic'),input:$('#question'),status:$('#micStatus'),
 available:()=>!$('#tryAnswer').disabled,
 before:stopPreview,
 transcribe:(wav,lang)=>api.transcribe(wav,lang),cancelMic:api.cancelMic,
 submit:question=>{$('#question').value=question;$('#ask').requestSubmit()}
})
$('#trial').addEventListener('toggle',()=>{if(!$('#trial').open)mic.cancel()})
const picker=createVoicePicker({api,stopPreview,cancelQuestion:mic.cancel,update})
const mode=()=>$('input[name=mode]:checked').value
const selected=()=>documents.filter(doc=>mode()==='both'||doc.kind===mode())
const pendingUrl=()=>mode()!=='content'&&$('#url').value.trim()
const notes=()=>mode()==='web'?'':$('#notes').value.trim()
function resetPreview(){
 preview=null
 $('#sampleAnswer').textContent=''
 $('#sampleSources').textContent=''
 $('#reveal').hidden=true
}
function status(msg,error=false){
 $('#status').textContent=msg
 $('#status').className=error?'error':''
}
function update(){
 const locked=busy||picker.busy()
 for(const el of document.querySelectorAll('button,textarea,select,input'))el.disabled=locked
 picker.render()
 const web=mode()!=='content',content=mode()!=='web'
 $('#webPanel').hidden=!web
 $('#contentPanel').hidden=!content
 const active=selected()
 const sites=active.filter(doc=>doc.kind==='web').length,files=active.length-sites
 const missing=[],included=[]
 if(sites)included.push(sites===1?'1 website':sites+' websites')
 if(pendingUrl())included.push('link to import')
 if(files)included.push(files===1?'1 file':files+' files')
 if(notes())included.push('pasted text')
 if(web&&!sites&&!pendingUrl())missing.push('a public link')
 if(content&&!files&&!notes())missing.push('a file or pasted text')
 const alternative=mode()==='both'&&missing.length===1?', or select '+(sites||pendingUrl()?'Web link':'Upload content'):''
 $('#included').textContent=(included.length?'Selected · '+included.join(' + ')+'. ':'')+
  (missing.length?'Add '+missing.join(' and ')+alternative+'.':pendingUrl()?'The link will be imported before testing or saving.':'Ready to answer questions.')
 $('#generate').disabled=locked||!picker.ready()||!portrait||!$('#voice').value||missing.length>0
 $('#tryAnswer').disabled=locked||missing.length>0
 $('#mic').disabled=$('#tryAnswer').disabled
 if($('#mic').disabled)mic.cancel()
 $('#importSite').disabled=locked||!pendingUrl()
 $('#listen').disabled=locked||!picker.ready()||!$('#voice').value
}
async function run(msg,action){
 if(busy||picker.busy())return
 busy=true;update();status(msg);$('#reveal').hidden=true
 try{await action()}catch(e){status(e.message,true)}
 finally{busy=false;update()}
}
let importing=false
api.progress(msg=>importing?$('#siteStatus').textContent=msg:status(msg))
$('#cancelSite').onclick=()=>api.cancelWebsite()
$('#url').onkeydown=e=>{if(e.key==='Enter')$('#importSite').click()}
$('#importSite').onclick=()=>run('',importWebsite)
async function importWebsite(){
 const url=$('#url').value.trim()
 if(!url)throw Error('Enter a website address.')
 importing=true
 $('#url').disabled=true
 $('#importSite').hidden=true
 $('#cancelSite').hidden=false
 $('#cancelSite').disabled=false
 $('#siteStatus').textContent='Checking website access…'
 try{
  const {pages,errors,skipped,limited}=await api.website(url,Number($('#limit').value))
  const name=pages[0].url
  const entries=websiteEntries(pages)
  const summary=pages.length+(pages.length===1?' page':' pages')+' · '+skipped+' skipped'+(limited?' · Import limit reached':'')
  const sources=pages.map(p=>p.url).concat(errors).join('\n')
  const previous=documents.findIndex(doc=>doc.sources&&doc.name===name)
  if(previous>=0)documents.splice(previous,1)
  documents.push({kind:'web',name,entries,summary,sources})
  renderList()
  $('#siteStatus').textContent='Imported '+summary+'. Review sources below.'
  $('#url').value=''
 }catch(err){
  $('#siteStatus').textContent=err.message.replace(/^Error invoking remote method .*?Error: /,'')
  throw Error('Website import failed. '+$('#siteStatus').textContent)
 }finally{
  importing=false;$('#url').disabled=false
  $('#importSite').hidden=false;$('#cancelSite').hidden=true
 }
}
async function selectedBook(){
 if(pendingUrl())await importWebsite()
 const active=selected(),book=active.flatMap(doc=>doc.entries).concat(chunks(notes(),'Notes'))
 if(mode()!=='content'&&!book.some(entry=>entry.web))throw Error('Import a readable website first.')
 if(mode()!=='web'&&!book.some(entry=>!entry.web))throw Error('Upload a readable document or paste some text.')
 return book
}
for(const radio of document.querySelectorAll('input[name=mode]'))radio.onchange=()=>{
 renderList();status('');update()
}
$('#choose').onclick=()=>$('#photo').click()
$('#add').onclick=()=>$('#docs').click()
$('#notes').oninput=$('#url').oninput=()=>{resetPreview();update()}
$('#photo').onchange=e=>run('Finding the face and removing the background…',async()=>{
 const file=e.target.files[0];e.target.value=''
 stopPreview()
 portrait=await prepare(file)
 detachPortrait?.()
 const img=$('#stage img')
 img.src='data:image/png;base64,'+portrait.png
 img.hidden=false;$('#empty').hidden=true
 await img.decode()
 detachPortrait=window.TAS.motion.animate($('#stage canvas'),img,portrait,()=>playing)
 $('#choose').textContent='Replace portrait'
 status('Portrait ready.')
})
function renderList(){
 resetPreview()
 $('#list').replaceChildren()
 for(const doc of selected()){
  const row=document.createElement('div'),remove=document.createElement('button')
  row.textContent=doc.name+' · '+doc.entries.length+(doc.entries.length===1?' passage':' passages')
  remove.textContent='×';remove.title='Remove '+doc.name;remove.setAttribute('aria-label',remove.title)
  remove.onclick=()=>{documents.splice(documents.indexOf(doc),1);renderList();update();status('');if(doc.sources)$('#siteStatus').textContent='Website removed.'}
  row.append(remove);$('#list').append(row)
  if(doc.sources){
   const details=document.createElement('details'),label=document.createElement('summary')
   label.textContent=doc.summary+' · View URLs'
   details.append(label,document.createTextNode(doc.sources));$('#list').append(details)
  }
 }
}
$('#docs').onchange=e=>run('Reading documents…',async()=>{
 const files=[...e.target.files];e.target.value=''
 const errors=[]
 for(const file of files){
  try{
   const entries=await extract(file)
   documents.push({kind:'content',name:file.name,entries})
  }catch(error){errors.push(error.message)}
 }
 renderList()
 status(errors.join(' ')||'Documents ready.',errors.length>0)
})
$('#ask').onsubmit=e=>{
 e.preventDefault()
 const question=$('#question').value.trim()
 if(!question||$('#tryAnswer').disabled)return
 return run('Checking your sources…',async()=>{
  preview??=window.createAvatarAnswer(await selectedBook())
  $('#sampleAnswer').textContent='Checking the selected sources…'
  $('#sampleSources').textContent=''
  const result=await preview(question,api.rank)
  $('#sampleAnswer').textContent=result.display||result.text
  $('#sampleSources').textContent=result.source||''
  status('')
 })
}
$('#listen').onclick=()=>run('Preparing preview…',async()=>{
 stopPreview()
 const ctx=previewContext??=new AudioContext()
 if(ctx.state==='suspended')await ctx.resume()
 const {audio,timing,text}=await api.preview($('#voice').value,picker.profile())
 const buf=await ctx.decodeAudioData(new Uint8Array(audio).buffer)
 const source=ctx.createBufferSource()
 source.buffer=buf;source.connect(ctx.destination)
 let track=null
 if(portrait){
  const {dsp,motion}=window.TAS
  track=dsp.analyse(buf,motion.timingOptions(buf,timing,text))
  track.cues=motion.plan(track,text)
 }
 source.onended=()=>{
  source.disconnect()
  if(playing?.source===source)playing=null
 }
 playing={ctx,source,track,start:ctx.currentTime}
 source.start(playing.start)
 status('')
})
$('#generate').onclick=()=>run('Choose where to save the app…',async()=>{
 stopPreview()
 const book=await selectedBook()
 const file=await api.generate({portrait,voice:$('#voice').value,voiceProfile:picker.profile(),book})
 status(file?'Saved '+file:'Save canceled.')
 $('#reveal').hidden=!file
})
$('#reveal').onclick=()=>api.reveal()
const voices=await api.voices()
for(const name of voices)$('#voice').add(new Option(name,name))
if(!voices.length)status('Install a Windows desktop speech voice and restart the creator.',true)
update()
