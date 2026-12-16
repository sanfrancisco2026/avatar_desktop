const guide=[
 ['How can I create an avatar?', 'Open Creator, give your avatar a name and choose a portrait and a voice. Add a document, paste some notes or import a website. Test a question, then choose Save & chat. You can export a portable copy from Library.'],
 ['Can I use this offline?', 'Yes. Once you see Offline ready, you can close the launcher and use this same browser profile offline. Chat, speech, microphone input and document processing run on your device. Importing a new website requires an internet connection and the local launcher.'],
 ['How do I ask by voice?', 'Click the microphone beside the question box, allow access and ask your question. Pause or click the microphone again to finish. Your browser transcribes the recording locally. Press Escape to cancel.'],
 ['What is an avatar file?', 'An .avatar file includes the portrait, voice selection, speed and saved source text. Open it in another copy of Avatar Studio to use the same avatar. Share the file only with people who can read that content.']
]
export const examples=guide.slice(0,3).map(pair=>pair[0])
export const guideAnswer=question=>guide.find(([q])=>q.toLowerCase()===question.toLowerCase())?.[1]
export function base64(blob){
 return new Promise((resolve,reject)=>{
  const reader=new FileReader()
  reader.onerror=()=>reject(reader.error)
  reader.onload=()=>resolve(reader.result.split(',')[1])
  reader.readAsDataURL(blob)
 })
}
export async function demo(){
 const [landmarks,png]=await Promise.all([fetch('assets/mira.json').then(r=>r.json()),fetch('assets/mira.png').then(r=>r.blob()).then(base64)])
 return {id:'demo',name:'Mira',voice:'kristin',speed:1,portrait:{...landmarks,png,matte:1},book:guide.map(pair=>({loc:'Avatar Studio guide',t:pair.join('\n')}))}
}
export const srcOf=a=>'data:image/png;base64,'+a.portrait.png
export const group=item=>{
 if(item.web){try{return new URL(item.loc).hostname||item.loc}catch{}}
 return item.loc.replace(/ · p\.\d+$/,'')
}
export const groups=book=>[...new Set(book.map(group))]
export const count=book=>{const n=groups(book).length;return n+' source'+(n===1?'':'s')}

let db
export function connect(){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open('avatar-studio',1)
  open.onupgradeneeded=()=>open.result.createObjectStore('avatars',{keyPath:'id'})
  open.onerror=()=>reject(open.error)
  open.onsuccess=()=>{db=open.result;resolve()}
 })
}
// Older packages have the landmarks already. Reuse them and remove only
// the background. Leave the original local record untouched until Save.
async function transparent(avatar,decoded){
 if(!avatar)return
 const {portrait}=avatar
 if(portrait.matte===1&&(!decoded||window.TAS.matte.hasAlpha(decoded)))return avatar
 const image=decoded||new Image()
 if(!decoded){image.src=srcOf(avatar);await image.decode()}
 const {cutPortrait}=await import('./prepare.mjs')
 return {...avatar,portrait:await cutPortrait(image,portrait.pts,portrait.h)}
}
export async function records(method,...args){
 const result=await new Promise((resolve,reject)=>{
  const t=db.transaction('avatars',method.startsWith('get')?'readonly':'readwrite')
  const req=t.objectStore('avatars')[method](...args)
  t.oncomplete=()=>resolve(req.result)
  t.onabort=()=>reject(t.error||Error('Could not access local storage.'))
 })
 if(method==='get')return transparent(result)
 if(method==='getAll'){
  for(let i=0;i<result.length;i++)result[i]=await transparent(result[i])
 }
 return result
}
export function pack(avatar){
 const {name,voice,speed,portrait,book}=avatar
 if(!name.trim())throw Error('Enter a name for your avatar.')
 if(!book.length)throw Error('Add at least one knowledge source.')
 const out=new Blob([JSON.stringify({format:'avatar-web',version:1,name:name.trim(),voice,speed,portrait,book})],{type:'application/octet-stream'})
 if(out.size>64*1024*1024)throw Error('This avatar exceeds 64 MB. Remove a source and try again.')
 return out
}
export function download(a){
 const link=document.createElement('a')
 link.href=URL.createObjectURL(pack(a))
 link.download=a.name.trim().replace(/[^\p{L}\p{N}_ -]/gu,'_')+'.avatar'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
function validPoints(pts){
 const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<3000&&Math.abs(p.y)<3000
 return pts&&['eyeL','eyeR','mouthL','mouthR','mouthTop','mouthBot','chin'].every(k=>point(pts[k]))&&
 ['lipInner','lipOuter'].every(k=>Array.isArray(pts.ext?.[k])&&pts.ext[k].length===20&&pts.ext[k].every(point))
}
export async function unpack(file){
 if(file.size>64*1024*1024)throw Error('This file exceeds 64 MB.')
 try{
  const {format,version,name,voice,speed,portrait,book}=JSON.parse(await file.text())
  if(format!=='avatar-web'||version!==1||typeof name!=='string'||!name.trim()||name.length>40||
    !['kristin','joe'].includes(voice)||!Number.isFinite(speed)||speed<.75||speed>1.3||
    !Array.isArray(book)||!book.length||book.length>100000||
    !book.every(p=>typeof p?.loc==='string'&&typeof p.t==='string'&&(!p.title||typeof p.title==='string'))||
    !Number.isInteger(portrait.h)||portrait.h<150||portrait.h>1500||!validPoints(portrait.pts)||
    !/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(portrait.png))throw Error()
  const image=new Image()
  image.src=srcOf({portrait})
  await image.decode()
  if(image.width*image.height>25000000)throw Error()
  return transparent({name:name.trim(),voice,speed,portrait,book,id:crypto.randomUUID()},image)
 }catch{throw Error('Choose a valid .avatar exported by Avatar Studio for web.')}
}
