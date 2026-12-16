const get=id=>document.getElementById(id),sw=navigator.serviceWorker
const loadScript=path=>new Promise((resolve,reject)=>{
 const script=document.createElement('script')
 script.src='core/'+path+'.js'
 script.onload=resolve
 script.onerror=()=>reject(Error('Could not load '+path))
 document.head.append(script)
})
function prepare(){
 if(sw.controller)return Promise.resolve()
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error('Installation timed out. Check the launcher and disk space.')),300000)
  sw.addEventListener('controllerchange',()=>{clearTimeout(timeout);resolve()},{once:true})
  sw.addEventListener('message',({data:m})=>{
   if(m.type!=='install')return
   if(m.error)return reject(Error(m.error))
   const pct=Math.floor(100*m.bytes/m.total)
   get('percent').textContent=pct+'%'
   document.querySelector('progress').value=pct
  })
  sw.register('./sw.js',{scope:'./'}).then(reg=>{
   if(!reg)throw Error('Enable service workers in the browser and try again.')
   const worker=reg.installing
   worker?.addEventListener('statechange',()=>{
    if(worker.state==='redundant'&&!sw.controller)reject(Error('Offline installation failed. Check available storage.'))
   })
  }).catch(reject)
 })
}
async function repair(){
 try{
  const reg=await sw?.getRegistration('./')
  await reg?.unregister()
  const prefix='avatar-web:'+new URL('./',location).href+':'
  for(const k of await caches.keys())if(k.startsWith(prefix))await caches.delete(k)
 }finally{location.reload()}
}
async function status(){
 const channel=new MessageChannel()
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Offline storage did not respond.')),12000)
  channel.port1.onmessage=({data})=>{clearTimeout(timer);resolve(data);channel.port1.close()}
  sw.controller.postMessage('status',[channel.port2])
 })
}
document.querySelector('main').inert=document.querySelector('header').inert=true
try{
 if(!sw||!isSecureContext)throw Error('Use Start Web and open the local address in Edge or Chrome.')
 await prepare()
 const installed=await status()
 if(installed.missing.length)throw Error('Some offline files are missing. Restart the launcher and try again.')
 for(const file of ['dsp','viseme','rig','raster','render','lips','matte','mic'])await loadScript(file)
 const ui=await import('./ui.mjs')
 await ui.start(installed,repair)
 get('connect').textContent='Offline ready'
 get('setup').hidden=true
 document.querySelector('main').inert=document.querySelector('header').inert=false
}catch(error){
 console.error(error)
 get('loading').textContent=error.message
 get('retry').hidden=false
 get('retry').onclick=repair
}
