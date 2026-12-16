// Piper inserts a blank after each phoneme. Read the IDs from this voice's
// own map so the correction does not depend on hard-coded token numbers.
export function clarifyLibrary(ids,text,config){
 if(config.dataset!=='kristin'||!/\blibrar(?:y|ies)\b/i.test(text))return
 const map=config.phoneme_id_map
 // Kristin can shorten "lie" in connected speech. Sustain the glide and
 // give "brer" a light secondary stress, leaving Joe's pronunciation alone.
 const original='lˈaɪbɹəɹi',clear='lˈaɪːbɹˌɛɹi'
 if([...original+clear+'_'].some(phone=>!map[phone]?.length))return
 const encode=ipa=>Array.from(ipa,phone=>[...map[phone],...map._]).flat()
 const from=encode(original),to=encode(clear)
 // Match only the spoken stem. Keep the final /z/ of libraries or library's,
 // sentence boundaries, punctuation and all other phonemes as supplied.
 for(let i=0;i<=ids.length-from.length;i++){
  if(ids[i]!==from[0]||!from.every((id,j)=>ids[i+j]===id))continue
  ids.splice(i,from.length,...to)
  i+=to.length-1
 }
}
