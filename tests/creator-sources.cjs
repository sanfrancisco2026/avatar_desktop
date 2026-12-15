// Run via Electron. Use the real creator renderer, file parser and preload,
// with deterministic website and export handlers instead of network and UI.
const {app,BrowserWindow,ipcMain}=require('electron')
const path=require('node:path')
const assert=require('node:assert/strict')
const books=[]
ipcMain.handle('voices',()=>['Test voice'])
ipcMain.handle('rank',(_,q,passages,check)=>require('../player/rerank').rank(q,passages,check))
ipcMain.handle('generate',(_,data)=>{books.push(data.book);return 'mock.exe'})
ipcMain.handle('website',(_,url)=>{
 if(url.includes('broken'))throw Error('No readable pages')
 return {pages:[{url,title:'Membership',text:'Membership costs $15 per month. Children join free.'}],errors:[],skipped:0,limited:false}
})
app.whenReady().then(async()=>{
 const win=new BrowserWindow({show:false,width:1030,height:790,webPreferences:{
  preload:path.resolve(__dirname,'../creator/bridge.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
 const wc=win.webContents
 await win.loadFile(path.resolve(__dirname,'../creator/index.html'))
 const results=await wc.executeJavaScript('('+async function(){
  const $=s=>document.querySelector(s)
  for(let i=0;i<100&&!$('#voice').value;i++)await new Promise(r=>setTimeout(r,30))
  if(!$('#voice').value)throw Error('Creator did not initialize')
  const mode=value=>$('input[value="'+value+'"]').click()
  const enter=(field,text)=>{$(field).value=text;$(field).dispatchEvent(new Event('input'))}
  const tryIt=async(question='Explain membership in detail')=>{
   $('#trial').open=true
   enter('#question',question)
   await $('#ask').onsubmit({preventDefault(){}})
   return [$('#sampleAnswer').textContent,$('#sampleSources').textContent]
  }
  const results={}
  results.empty=$('#tryAnswer').disabled
  enter('#url','https://public.test')
  results.needsContent=$('#tryAnswer').disabled
  mode('web')
  results.web=await tryIt()
  results.webOnly=$('#contentPanel').hidden&&!$('#webPanel').hidden
  await $('#generate').onclick()
  mode('content')
  results.contentOnly=$('#webPanel').hidden&&!$('#contentPanel').hidden
  results.noLeak=$('#tryAnswer').disabled&&!$('#sampleAnswer').textContent
  const dt=new DataTransfer()
  dt.items.add(new File(['Membership includes weekend workshops.'],'guide.txt'))
  $('#docs').files=dt.files
  await $('#docs').onchange({target:$('#docs')})
  enter('#notes','Membership is open to local residents.')
  results.content=await tryIt()
  await $('#generate').onclick()
  mode('both')
  results.mixed=await tryIt()
  results.specific=await tryIt('How much does membership cost?')
  results.unlisted=await tryIt('How much does a senior membership cost?')
  await $('#generate').onclick()
  enter('#url','https://broken.test')
  await $('#generate').onclick()
  results.error=$('#status').textContent
  enter('#url','')
  $('#list button').click()
  results.removed=$('#tryAnswer').disabled&&!$('#sampleAnswer').textContent
  return results
 }+')()')
 assert.ok(results.empty&&results.needsContent&&results.webOnly&&results.contentOnly&&results.noLeak&&results.removed)
 assert.match(results.web[0],/\$15/)
 assert.doesNotMatch(results.web[0],/workshops/)
 assert.doesNotMatch(results.content[0],/\$15/)
 assert.match(results.content[0],/workshops/)
 assert.match(results.content[0],/residents/)
 assert.match(results.mixed[0],/\$15/)
 assert.match(results.mixed[0],/workshops/)
 assert.match(results.mixed[0],/residents/)
 assert.match(results.mixed[1],/public\.test/)
 assert.deepEqual(results.specific,['Membership costs $15 per month.','https://public.test'])
 assert.match(results.unlisted[0],/couldn’t find/)
 assert.equal(results.unlisted[1],'')
 assert.match(results.error,/No readable pages/)
 assert.deepEqual(books.map(book=>book.map(p=>p.loc)),[['https://public.test'],['guide.txt','Notes'],['https://public.test','guide.txt','Notes']])
 console.log('All three previews and export payloads passed. Invalid import blocked. Removal cleared the preview.')
 app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
