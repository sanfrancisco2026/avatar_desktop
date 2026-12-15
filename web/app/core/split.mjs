export function speechParts(text){
 const parts=[]
 let rest=text.trim()
 // Prefer a short opening sentence or clause, then larger chunks for
 // continuous delivery. Leave short answers and long single words intact.
 while(rest.length>(parts.length?440:150)){
  const limit=parts.length?440:120
  const head=rest.slice(0,limit)
  let cut
  if(!parts.length){
   const sentence=head.match(/^[\s\S]{27,}?(?:[.!?](?=\s)|\n)/)
   cut=sentence?sentence[0].length:Math.max(head.lastIndexOf(', ')+1,head.lastIndexOf('; ')+1,head.lastIndexOf(': ')+1)
  }else{
   cut=Math.max(head.lastIndexOf('\n'),head.lastIndexOf('. ')+1,head.lastIndexOf('? ')+1,head.lastIndexOf('! ')+1)
  }
  if(cut<(parts.length?150:28))cut=head.lastIndexOf(' ')
  if(cut<1){
   cut=rest.search(/\s/)
   if(cut<1||cut>440)cut=440
  }
  parts.push(rest.slice(0,cut).trim())
  rest=rest.slice(cut).trimStart()
 }
 if(rest)parts.push(rest)
 return parts
}
