// Each engine has a separate worker. Cancellation terminates native WASM work too.
export function engine(file,classic=false){
 let thread,seq=0
 const pending=new Map()
 function reset(message='Canceled'){
  thread?.terminate()
  thread=null
  for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error(message))}
  pending.clear()
 }
 function get(){
  if(thread)return thread
  const w=thread=new Worker(new URL('../workers/'+file,import.meta.url),{type:classic?'classic':'module'})
  w.onmessage=({data:{id,error,value}})=>{
   const task=pending.get(id)
   if(!task)return
   clearTimeout(task.timer);pending.delete(id)
   if(error)task.reject(Error(error));else task.resolve(value)
  }
  w.onerror=event=>{if(thread===w)reset(event.message||'Unable to start '+file)}
  return w
 }
 return {reset,run:(type,value)=>new Promise((resolve,reject)=>{
  const w=get(),id=++seq,timer=setTimeout(()=>reset('Timed out waiting for '+file),120000)
  pending.set(id,{resolve,reject,timer})
  w.postMessage({id,type,value})
 })}
}
