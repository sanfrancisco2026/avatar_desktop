export function chunks(text,loc){
 const list=[]
 // Keep FAQ entries, paragraphs and table rows separate for retrieval.
 let s=text.replace(/\r\n?/g,'\n').replace(/[^\S\n]+/g,' ').replace(/ *\n+ */g,'\n').trim()
 while(s){
  let n=s.length
  if(n>1100){
   n=Math.max(s.lastIndexOf('. ',1100),s.lastIndexOf('\n',1100))+1
   if(n<450)n=s.lastIndexOf(' ',1100)
   if(n<450)n=1100
  }
  list.push({loc,t:s.slice(0,n).trimEnd()})
  s=s.slice(n).trimStart()
 }
 return list
}
export function websiteEntries(pages){
 return pages.flatMap(({url,title,text})=>{
  const entries=[]
  let group=[]
  function flush(){
   if(group.length)entries.push({loc:url,title,web:true,t:group.join('\n')})
   group=[]
  }
  for(const line of text.split(/\n+/)){
   for(const {t} of chunks(line,url)){
    if(group.join('\n').length+t.length>1100)flush()
    group.push(t)
   }
  }
  flush()
  return entries
 })
}
export async function extract(file){
 if(file.size>30*1024*1024)throw Error(file.name+' exceeds 30 MB.')
 const bytes=new Uint8Array(await file.arrayBuffer()),name=file.name
 let result=[]
 if(/\.pdf$/i.test(name)){
  const pdf=await import('../vendor/pdf.min.mjs')
  pdf.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdf.worker.min.mjs',import.meta.url).href
  const task=pdf.getDocument({data:bytes,isEvalSupported:false,disableFontFace:true})
  try{
   const doc=await task.promise
   for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i),text=await page.getTextContent()
    result.push(...chunks(text.items.map(x=>x.str).join(' '),name+' · p.'+i))
    page.cleanup()
   }
  }finally{await task.destroy()}
 }else if(/\.docx$/i.test(name)){
  const {unzipSync}=await import('../vendor/fflate.mjs')
  const xml=unzipSync(bytes,{filter:f=>f.name==='word/document.xml'&&f.originalSize<30*1024*1024})['word/document.xml']
  if(!xml)throw Error('Cannot read '+name)
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(xml),'application/xml')
  result=chunks(Array.from(doc.getElementsByTagNameNS('*','p'),p=>p.textContent).join('\n'),name)
 }else if(/\.html?$/i.test(name)){
  // Template content stays inert, including scripts, frames and remote images.
  const template=document.createElement('template')
  template.innerHTML=new TextDecoder().decode(bytes)
  const root=template.content
  root.querySelectorAll('script,style,iframe,noscript,svg,nav,form,template').forEach(node=>node.remove())
  root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,tr,br,div').forEach(node=>node.after('\n'))
  result=chunks(root.textContent,name)
 }else if(/\.json$/i.test(name)){
  const {pages}=JSON.parse(new TextDecoder().decode(bytes))
  if(!Array.isArray(pages)||!pages.every(p=>typeof p?.url==='string'&&/^https?:\/\//.test(p.url)&&typeof p.text==='string'&&(!p.title||typeof p.title==='string')))
   throw Error('Use a site snapshot with pages containing a URL and text.')
  result=websiteEntries(pages)
 }else if(/\.(txt|md|csv)$/i.test(name))result=chunks(new TextDecoder().decode(bytes),name)
 else throw Error('Unsupported document type.')
 if(!result.length)throw Error(name+' contains no readable text. Use a document with selectable text.')
 return result
}
