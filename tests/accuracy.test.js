const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),vm=require('node:vm')
const window={}
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../player/answer.js'),'utf8'),{window})
const index=window.createAvatarAnswer
const {rank}=require('../player/rerank')
const local={skip:!fs.existsSync(path.resolve(__dirname,'../.cache/qa.onnx'))}

test('spaced and joined names select the named platform and skip unrelated mentions of features',async()=>{
 const {websiteEntries}=await import('../creator/content.mjs')
 const url='https://www.aistudytools.test/'
 const book=websiteEntries([
  {url:url+'finance',title:'An example',text:'Convertible features apply to a particular security.'},
  {url:url+'prizes',title:'Award',text:'A webinar feature for the winner of an annual award.'},
  {url,title:'AIStudyTools | Teaching and learning',text:[
   'Self-paced courses with online tools for educators and learners.',
   'What we offer','Courses','Interactive lessons include progress checks and certificates.',
   'Faculty','Build practice quizzes and simulated classroom exercises.',
   'Student','Review your work with automatic feedback from an evaluator.',
   'Researcher','Check citations and identify possible journals for a manuscript.',
   'Popular courses','Some finance courses are sold separately.',
   'FAQ','Do I need a key?','Sometimes. Check each tool for its requirements.'
  ].join('\n')},
  {url:url+'research',title:'Researcher tools | AIStudyTools',text:'Pick a tool\nReference helper\nFind missing references before submitting your paper.'},
  {url:'https://www.other.test/',title:'Other',text:'Features\nNews\nRead the latest competition news and find webinars.'}
 ])
 const ask=index(book)
 for(const q of ['Tell me about the features of AI Study Tools?','What features does AIStudyTools offer?','What is aistudytools.test?']){
  const result=await ask(q,rank)
  assert.equal(result.source,url)
  for(const term of ['quizzes','feedback','citations','certificates'])assert.ok(result.text.includes(term))
  assert.doesNotMatch(result.text,/convertible|award|webinar|finance|competition/i)
 }
 const audience=await ask('How does AI Study Tools help researchers?',rank)
 assert.match(audience.text,/Reference helper/)
 assert.doesNotMatch(audience.text,/quizzes/)
 assert.equal((await ask('Do I need a key?',rank)).text,'Sometimes. Check each tool for its requirements.')
})

test('another site and a dedicated features page work without a predefined answer',()=>{
 const root='https://maploom.test/'
 const ask=index([{web:true,title:'MapLoom',loc:root,t:'MapLoom is an editor for community maps and location data.'},
  {web:true,title:'Capabilities',loc:root+'features/',t:'Key features\nRoute editor\nDraw trails and mark water stops on a walking map.\nPricing\nFind an affordable plan for your business.'}])
 const result=ask('Tell me about the features of Map Loom?')
 assert.match(result.text,/Draw trails/)
 assert.doesNotMatch(result.text,/affordable/)
 assert.ok(result.source.includes(root+'features/'))
})

test('a precise fact is not inferred from a different plan, date, site title or neighboring sentence',local,async()=>{
 const ask=index([
  {web:true,title:'Visitor pass',loc:'https://museum.test/',t:'A student pass costs $8. The visitor pass includes gallery entry. Children join free.'},
  {loc:'Guide',t:'The family pass costs $75. The ferry costs $25. The museum opens at 9 am. The museum café opens at 7 am.'},
  {loc:'Guide 2',t:'The museum is closed on Monday. The museum was founded in 1980 by Mara West. The museum is located at 56 Ridge Road.'},
  {loc:'Dates',t:'The admission deadline for 2025 was April 25. The admission deadline for 2026 is April 2.'}
 ])
 for(const [q,expected] of [['How much is the family pass?','The family pass costs $75.'],
  ['What time does the museum open?','The museum opens at 9 am.'],
  ['Is the museum open on Mondays?','The museum is closed on Monday.'],
  ['When was the museum founded?','The museum was founded in 1980 by Mara West.'],
  ['Where is the museum?','The museum is located at 56 Ridge Road.'],
  ['When is the admission deadline for 2026?','The admission deadline for 2026 is April 2.']]){
  assert.equal((await ask(q,rank)).text,expected,q)
 }
 for(const q of ['How much is the visitor pass?','What are the museum hours on Sundays?','How much is a senior pass?','Why is the museum closed?','When is the admission deadline for 2027?']){
  assert.equal((await ask(q,rank)).source,undefined,q)
 }
})
test('the reader rejects a missing person and separates a person from a date',local,async()=>{
 const ask=index([{loc:'School',t:'The school was founded in 1978. The principal is Reema Gupta.'}])
 assert.equal((await ask('Who founded the school?',rank)).source,undefined)
 const both=await ask('When was the school founded and who is the principal?',rank)
 assert.match(both.text,/1978/)
 assert.match(both.text,/Reema Gupta/)
})
test('two identical price claims with different amounts are flagged and cited',local,async()=>{
 const ask=index([{loc:'Tickets.pdf',t:'The pass costs $20.'},{loc:'Update.txt',t:'The pass costs $25.'}])
 const r=await ask('How much is the pass?',rank)
 assert.match(r.text,/different prices/)
 assert.match(r.text,/\$20/)
 assert.match(r.text,/\$25/)
 assert.match(r.source,/Tickets.pdf/)
 assert.match(r.source,/Update.txt/)
})
