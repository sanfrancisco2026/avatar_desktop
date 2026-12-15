const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const window={}
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../player/answer.js'),'utf8'),{window})
const index=window.createAvatarAnswer

const web={web:true,title:'Museum membership',loc:'https://museum.test/join',t:'Membership costs $15 per month. Children join free.'}
const upload={loc:'Guide.pdf · p.2',t:'Membership includes unlimited entry. Members may book workshops. Children join free.'}
const notes={loc:'Notes',t:'Membership is available only to residents. Students must bring photo ID.'}
const irrelevant={loc:'other.txt',t:'The aquarium closes on Wednesdays.'}
test('answers a multi-part question using uploaded pages, a website and notes',()=>{
 const ask=index([web,upload,notes,irrelevant])
 const result=ask('Give me a comprehensive response about membership costs, benefits and eligibility.')
 assert.match(result.text,/\$15/)
 assert.match(result.text,/workshops/)
 assert.match(result.text,/residents/)
 assert.match(result.text,/photo ID/)
 assert.equal(result.text.match(/Children join free/g)?.length,1)
 assert.doesNotMatch(result.text,/aquarium|\[\d\]|https:|\.pdf/)
 assert.doesNotMatch(result.source,/other\.txt/)
 for(const loc of [web.loc,upload.loc,notes.loc])assert.ok(result.source.includes(loc))
 for(const [i,paragraph] of result.display.split('\n\n').entries()){
  const ref='['+(i+1)+']'
  assert.ok(paragraph.endsWith(ref))
  assert.ok(result.source.split('\n')[i].startsWith(ref))
 }
 const summary=ask('Briefly explain membership')
 assert.ok(summary.text.length<result.text.length)
 assert.equal(summary.source.split('\n').length,1)
})
test('a large number of website results cannot displace relevant document evidence',()=>{
 const many=Array.from({length:40},(_,i)=>({...web,loc:web.loc+'/'+i,t:'Membership costs $15 per month.'}))
 for(const entries of [[...many,upload],[upload,...many]]){
  const result=index(entries)('Tell me about membership')
  assert.match(result.text,/unlimited entry/)
  assert.equal(result.text.match(/costs/g)?.length,1)
  assert.equal(result.source.split('\n').length,2)
 }
})
test('document-only answers combine pages and do not cite irrelevant material',()=>{
 const ask=index([upload,notes,irrelevant])
 const result=ask('What should I know about membership?')
 assert.match(result.text,/unlimited entry/)
 assert.match(result.text,/photo ID/)
 assert.doesNotMatch(result.text,/aquarium/)
 assert.equal(ask('Please describe astronomy').source,undefined)
})
test('a request for an overview can cover both types without a topic',()=>{
 const ask=index([upload,web])
 for(const q of ['Summarize both sources','Summarize the link and my file','Give me a comprehensive response based on the web link and uploaded content']){
  const result=ask(q)
  assert.match(result.text,/unlimited entry/)
  assert.match(result.text,/costs/)
 }
})
test('questions with two parts use evidence for each part and skip unrelated passages',()=>{
 const ask=index([web,upload,notes])
 const result=ask('How much is the membership fee and what do I get for it?')
 assert.match(result.text,/\$15/)
 assert.match(result.text,/workshops/)
 assert.doesNotMatch(result.text,/residents/)
 assert.equal(ask('What are the eligibility requirements for membership?').source,'Notes')
})
test('a direct question can isolate a sentence, while a broad topic includes supporting details',()=>{
 const ask=index([{loc:'Info.txt',t:'The café opens at 8 am. The ferry costs $40.'},
  {loc:'Solar.txt',t:'Solar power uses panels. Batteries store electricity. Inverters convert the current.'}])
 assert.equal(ask('When does the café open?').text,'The café opens at 8 am.')
 assert.match(ask('Explain solar power').text,/Batteries.*Inverters/)
})
test('web-only answers can use information under a relevant title',()=>{
 const result=index([{...web,t:'The fee is $15. Children join free.'}])('Describe membership')
 assert.match(result.text,/fee is \$15/)
 assert.match(result.text,/Children join free/)
 assert.equal(result.source,web.loc)
})
test('a specific question must not pull in unrelated facts simply because costs match',()=>{
 const ask=index([web,{loc:'Ferry.txt',t:'The ferry costs $40.'}])
 assert.doesNotMatch(ask('How much does membership cost?').text,/ferry/)
 assert.equal(ask('What are the costs of skiing?').source,undefined)
})
