import {prepare} from './prepare.mjs'
import {extract,chunks} from './content.mjs'
const $=s=>document.querySelector(s),documents=[],api=window.creator
let portrait,busy=false,audio
function status(msg,error=false){
 $('#status').textContent=msg
 $('#status').className=error?'error':''
}
function update(){
 for(const el of document.querySelectorAll('button,textarea,select'))el.disabled=busy
 $('#generate').disabled=busy||!portrait||!$('#voice').value||!(documents.length||$('#notes').value.trim())
 $('#listen').disabled=busy||!$('#voice').value
}
async function run(msg,action){
 if(busy)return
 busy=true;update();status(msg);$('#reveal').hidden=true
 try{await action()}catch(e){status(e.message,true)}
 finally{busy=false;update()}
}
api.progress(status)
$('#choose').onclick=()=>$('#photo').click()
$('#add').onclick=()=>$('#docs').click()
$('#notes').oninput=update
$('#photo').onchange=e=>run('Finding the face and removing the background…',async()=>{
 const file=e.target.files[0];e.target.value=''
 portrait=await prepare(file)
 $('img').src='data:image/png;base64,'+portrait.png
 $('img').hidden=false;$('#empty').hidden=true
 $('#choose').textContent='Replace portrait'
 status('Portrait ready.')
})
function renderList(){
 $('#list').replaceChildren()
 for(const doc of documents){
  const row=document.createElement('div'),remove=document.createElement('button')
  row.textContent=doc.name+' · '+doc.entries.length+' passages'
  remove.textContent='×';remove.title='Remove '+doc.name
  remove.onclick=()=>{documents.splice(documents.indexOf(doc),1);renderList();update();status('')}
  row.append(remove);$('#list').append(row)
 }
}
$('#docs').onchange=e=>run('Reading documents…',async()=>{
 const files=[...e.target.files];e.target.value=''
 for(const file of files){
  const entries=await extract(file)
  documents.push({name:file.name,entries});renderList()
 }
 status('Documents ready.')
})
$('#listen').onclick=()=>run('Preparing preview…',async()=>{
 audio?.pause()
 const bytes=await api.preview($('#voice').value)
 const src=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}))
 audio=new Audio(src);audio.onended=()=>URL.revokeObjectURL(src)
 await audio.play();status('')
})
$('#generate').onclick=()=>run('Choose where to save the app…',async()=>{
 audio?.pause()
 const book=documents.flatMap(doc=>doc.entries).concat(chunks($('#notes').value,'Notes'))
 const file=await api.generate({portrait,voice:$('#voice').value,book})
 status(file?'Saved '+file:'Save canceled.')
 $('#reveal').hidden=!file
})
$('#reveal').onclick=()=>api.reveal()
const voices=await api.voices()
for(const name of voices)$('#voice').add(new Option(name,name))
if(!voices.length)status('Install a Windows desktop speech voice and restart the creator.',true)
update()
