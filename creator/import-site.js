const {spawn}=require('node:child_process')
const path=require('node:path')
const {createInterface}=require('node:readline')
module.exports=function importSite(url,limit,signal,progress){
 return new Promise((resolve,reject)=>{
  const exe=path.resolve(__dirname,'../.cache/web-python/python.exe')
  const proc=spawn(exe,['-I',path.join(__dirname,'website.py')],{windowsHide:true,signal})
  proc.on('error',err=>reject(Error(signal.aborted?'Website import canceled.':err.message)))
  proc.stdin.on('error',()=>{})
  proc.stdin.end(JSON.stringify({url,limit})+'\n')
  let result,diagnostic=''
  proc.stderr.on('data',buf=>{diagnostic=(diagnostic+buf).slice(-500)})
  const lines=createInterface({input:proc.stdout})
  lines.on('line',line=>{
   try{
    const event=JSON.parse(line)
    if(event.progress)progress(event.progress)
    else result=event
   }catch(err){proc.kill();reject(err)}
  })
  proc.on('close',()=>{
   if(signal.aborted)return reject(Error('Website import canceled.'))
   if(!result?.pages?.length)return reject(Error(result?.error||diagnostic||'Could not read the website.'))
   resolve(result)
  })
 })
}
