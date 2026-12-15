self.window=self
importScripts('../core/answer.js')
let answer,models
onmessage=async({data:{id,type,value}})=>{
 try{
  if(type==='index'){
   answer=createAvatarAnswer(value)
   answer.warm()
   return postMessage({id,value:true})
  }
  if(!answer)throw Error('Open an avatar first.')
  const score=async(...params)=>{
   const {rank}=await (models??=import('../core/rerank.mjs'))
   return rank(...params)
  }
  postMessage({id,value:await answer(value,score)})
 }catch(err){postMessage({id,error:err.message})}
}
