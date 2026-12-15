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
  const pdf=await import('../node_modules/pdfjs-dist/build/pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc=new URL('../node_modules/pdfjs-dist/build/pdf.worker.mjs',import.meta.url).href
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
  const {unzipSync}=await import('../node_modules/fflate/esm/browser.js')
  const xml=unzipSync(bytes,{filter:f=>f.name==='word/document.xml'&&f.originalSize<30*1024*1024})['word/document.xml']
  if(!xml)throw Error('Cannot read '+name)
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(xml),'application/xml')
  result=chunks(Array.from(doc.getElementsByTagNameNS('*','p'),p=>p.textContent).join('\n'),name)
 }else if(/\.(txt|md|csv)$/i.test(name))result=chunks(new TextDecoder().decode(bytes),name)
 else throw Error('Unsupported document type.')
 if(!result.length)throw Error(name+' contains no readable text. Use a document with selectable text.')
 return result
}
