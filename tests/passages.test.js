const {test}=require('node:test')
const assert=require('node:assert/strict')
const path=require('node:path'),fs=require('node:fs'),os=require('node:os')
const vm=require('node:vm')

test('numbered passages cross pages, stop at the next heading, and speak in full',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'passage-test-'))
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
 fs.copyFileSync(path.resolve(__dirname,'../player/answer.js'),path.join(dir,'answer.js'))
 const verses=Array.from({length:16},(_,i)=>(i+1)+' A test passage with enough words to span several speech requests.')
 const book=[
  {loc:'Sample.pdf · p.1',t:'Psalm 90 CPDV [Online] 1 Previous. Psalm 91 CPDV [Online] Title '+verses.slice(0,4).join(' ')},
  {loc:'Sample.pdf · p.2',t:verses.slice(4,15).join(' ')},
  {loc:'Sample.pdf · p.2',t:verses[15]+' Psalm 92 CPDV [Online] 1 Following.'},
  {loc:'Guide.txt',t:'Chapter 4 First sentence.'},
  {loc:'Guide.txt',t:'Second sentence. Chapter 5 Other material.'}
 ]
 fs.writeFileSync(path.join(dir,'book.json'),JSON.stringify(book))
 const answer=require(path.join(dir,'answer.js'))
 answer.warm()
 const full=answer('Please provide the whole Psalm 91')
 assert.equal(full.text,['Title',...verses].join('\n'))
 assert.equal(full.source,'Sample.pdf · p.1–2')
 assert.equal(answer('Please red-sum 91.').text,full.text)
 assert.equal(answer('RedSOM 91').text,full.text)
 assert.equal(answer('Psalms 91:1-16').text,verses.join('\n'))
 assert.equal(answer('Psalm 91 verses 5 through 8').text,verses.slice(4,8).join('\n'))
 assert.equal(answer('Psalm 91:16').text,verses.at(-1))
 assert.match(answer('Psalm 91:17').text,/couldn’t locate/)
 assert.equal(answer('Read chapter 4').text,'First sentence. Second sentence.')
 const script=fs.readFileSync(path.resolve(__dirname,'../player/ui/chat.js'),'utf8')
 const splitter=script.slice(script.indexOf('function speechParts'),script.indexOf('async function speak'))
 const parts=vm.runInNewContext(splitter+';speechParts(input)',{input:full.text})
 assert.ok(parts.length>1&&parts.every(p=>p.length<=440))
 assert.ok(parts[0].length<=120)
 assert.ok(parts.slice(1).some(p=>p.length>150))
 assert.equal(parts.join(' ').replaceAll('\n',' '),full.text.replaceAll('\n',' '))
 const split=vm.runInNewContext(splitter+';speechParts')
 assert.equal(split('B, P, M, Y.').length,1)
 const opening='This is the short first sentence.'
 assert.equal(split(opening+' '+'Continue reading the next clause, '.repeat(12))[0],opening)
 assert.equal(split(opening+'\n'+'A second sentence follows. '.repeat(12))[0],opening)
 for(const text of ['x'.repeat(921),'word '.repeat(240).trim()]){
  const segments=split(text)
  assert.ok(segments.every(p=>p.length>0&&p.length<=440))
  assert.equal(segments.join('').replaceAll(' ',''),text.replaceAll(' ',''))
 }
})
