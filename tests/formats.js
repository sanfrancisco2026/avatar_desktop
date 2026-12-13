// Run via Electron after setup. Fixtures are generated in memory.
const {app,BrowserWindow}=require('electron')
const {zipSync,strToU8}=require('fflate')
const assert=require('node:assert/strict')
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false})
 try{
  const wc=win.webContents
  await win.loadFile(require('node:path').resolve(__dirname,'../creator/index.html'))
  await wc.executeJavaScript("document.body.textContent='Observatory is open.'")
  const pdf=await wc.printToPDF({})
  const docx=zipSync({'word/document.xml':strToU8('<w:document xmlns:w="urn:test"><w:p><w:t>Observatory is open.</w:t></w:p></w:document>')})
  for(const [name,bytes] of [['test.docx',docx],['test.pdf',pdf]]){
   const text=await wc.executeJavaScript("(async()=>{const {extract}=await import('./content.mjs');const file=new File([Uint8Array.from(atob('"+Buffer.from(bytes).toString('base64')+"'),x=>x.charCodeAt(0))],'"+name+"');return (await extract(file))[0].t})()")
   assert.match(text,/Observatory/)
   console.log(name+' OK')
  }
  app.exit(0)
 }catch(e){console.error(e);app.exit(1)}
})
