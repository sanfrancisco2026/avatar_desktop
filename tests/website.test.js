const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')

test('exported website text supports detailed, sourced and brief replies offline',async t=>{
 const {websiteEntries}=await import('../creator/content.mjs')
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'snapshot-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 const entries=websiteEntries([
  {url:'https://demo.test/join',title:'Membership',text:'Membership costs $15 per month. Children join free.'},
  {url:'https://demo.test/benefits',title:'Membership benefits',text:'Membership includes unlimited entry. Members can reserve workshops.'}
 ])
 fs.writeFileSync(path.join(dir,'book.json'),JSON.stringify(entries))
 fs.copyFileSync(path.resolve(__dirname,'../player/answer.js'),path.join(dir,'answer.js'))
 const answer=require(path.join(dir,'answer.js'))
 const reply=answer('Give me detailed information about membership')
 assert.match(reply.text,/Children join free/)
 assert.match(reply.text,/unlimited entry/)
 assert.match(reply.source,/\/join/)
 assert.match(reply.source,/\/benefits/)
 assert.ok(answer('Briefly describe membership').text.length<reply.text.length)
 assert.equal(answer('Which galaxies are red?').source,undefined)
})
