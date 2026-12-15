"""Optional rebuild from vosk-browser 0.0.8 dist/vosk.js. No dynamic JS evaluation."""
import base64
from pathlib import Path
import sys
import re

target = Path(__file__).resolve().parents[1] / "app/vendor"
bundle = Path(sys.argv[1]).read_text(encoding='utf8')
factory = re.search(r"var WorkerFactory = createBase64WorkerFactory\('([^']+)', null, false\);", bundle)
source = base64.b64decode(factory.group(1)).decode('utf8')
bundle = bundle[:factory.start()] + """
    const workerUrl = new URL('vosk.worker.js',document.currentScript.src);
    function WorkerFactory(){return new Worker(workerUrl)}
""" + bundle[factory.end():]

def replace(first, last, replacement):
    global source
    start = source.index(first)
    end = source.index(last, start)
    source = source[:start] + replacement + source[end:]

# Static closures with the same Emscripten conversion and cleanup rules.
replace('function createNamedFunction(', 'var emval_free_list=', """
function createNamedFunction(name,body) {
    const f=function(){'use strict';return body.apply(this,arguments)}
    Object.defineProperty(f,'name',{value:makeLegalFunctionName(name)})
    return f
}
""")
replace('function craftInvokerFunction(', 'function heap32VectorToArray(', """
function craftInvokerFunction(name,types,cls,invoke,target) {
    const first=types[1]!==null && cls!==null ? 1 : 2
    const stack=types.slice(1).some(t=>t&&t.destructorFunction===undefined)
    return function(...args){
        if(args.length!==types.length-2)throwBindingError('Wrong argument count for '+name)
        const cleanup=stack?[]:null
        const input=[target]
        for(let i=first;i<types.length;i++)input.push(types[i].toWireType(cleanup,i===1?this:args[i-2]))
        const result=invoke(...input)
        if(stack)runDestructors(cleanup)
        else for(let i=first;i<types.length;i++)types[i].destructorFunction?.(input[i-first+1])
        if(types[0].name!=='void')return types[0].fromWireType(result)
    }
}
""")
start = source.index('function __emval_get_method_caller(')
end = source.index('function ',source.index('return __emval_addMethodCaller(invokerFunction)}',start))
source = source[:start] + """
function __emval_get_method_caller(count,address) {
    const [ret,...types]=__emval_lookupTypes(count,address)
    return __emval_addMethodCaller((handle,name,destructors,ptr)=>{
        const args=types.map(t=>{
            const value=t.readValueFromPointer(ptr)
            ptr+=t.argPackAdvance
            return value
        })
        const result=handle[name](...args)
        types.forEach((t,i)=>t.deleteObject?.(args[i]))
        if(!ret.isVoid)return ret.toWireType(destructors,result)
    })
}
""" + source[end:]
# Service Worker already persists the model. Keep the expanded copy in memory.
source = source.replace("this.Vosk.syncFilesystem(false)", "Promise.resolve()").replace("this.Vosk.syncFilesystem(true)", "Promise.resolve()")
notice = '// vosk-browser 0.0.8, Apache 2.0. Modified for local workers and static bindings in tools/vosk.py.\n'
(target/'vosk.worker.js').write_text(notice+source,encoding='utf8')
(target/'vosk.js').write_text(notice+bundle,encoding='utf8')
