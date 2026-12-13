const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const run=(file,args)=>require('node:child_process').execFileSync(file,args,{stdio:'inherit',windowsHide:true})
if(process.platform!=='win32'||process.arch!=='x64')throw Error('Use Windows x64 and x64 Node.js')
process.chdir(__dirname)
fs.mkdirSync('.cache',{recursive:true})
function fetchAsset(name,url,sha){
 const file='.cache/'+name
 const valid=()=>fs.existsSync(file)&&crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')===sha
 if(valid())return
 console.log('Fetching '+name)
 run('curl.exe',['-fsSL','--retry','3',url,'-o',file])
 if(!valid())throw Error('Unexpected checksum for '+name)
}
const models='https://storage.googleapis.com/mediapipe-models/'
fetchAsset('face.task',models+'face_landmarker/face_landmarker/float16/1/face_landmarker.task','64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff')
fetchAsset('person.tflite',models+'image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite','c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0')
fetchAsset('nsis.7z','https://github.com/electron-userland/electron-builder-binaries/releases/download/nsis-3.0.4.1/nsis-3.0.4.1.7z','9877df902530f96357d13a7a31ae2b9df67f48b11ffc9a1700a7c961574ec5fa')
if(!fs.existsSync('.cache/nsis/Bin/makensis.exe'))run(require('7zip-bin').path7za,['x','-y','.cache/nsis.7z','-o.cache/nsis'])
const net=path.join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319')
run(path.join(net,'csc.exe'),['/nologo','/out:.cache/Speech.exe','/reference:'+path.join(net,'WPF/System.Speech.dll'),'Speech.cs'])
require('electron')

// Only the creator needs Python. Never ship the crawler in a player.
fetchAsset('python.zip','https://www.python.org/ftp/python/3.13.12/python-3.13.12-embed-amd64.zip','76f238f606250c87c6beac75dccd35ee99070a13490555936abb6cb64ecce3d0')
if(!fs.existsSync('.cache/web-python/python.exe'))run(require('7zip-bin').path7za,['x','-y','.cache/python.zip','-o.cache/web-python'])
fs.writeFileSync('.cache/web-roots.pem',require('node:tls').rootCertificates.join('\n'))
