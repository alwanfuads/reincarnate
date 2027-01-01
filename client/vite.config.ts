import { defineConfig, type Plugin } from 'vite';

/**
 * The physics engine ships its WebAssembly as text inside the script. As a file of its own it is a
 * quarter smaller, and the browser compiles it while it is still downloading.
 */
const physicsAsFile = (): Plugin => ({
  name: 'physics-as-file',
  apply: 'build',
  transform(code, id) {
    if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return null;
    const inline = /\{module_or_path:\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer\}/;
    if (!inline.test(code)) this.error('The physics package has changed; its WebAssembly was not found.');
    return { code: `import physicsWasm from './rapier_wasm3d_bg.wasm?url';\n${code.replace(inline, '{module_or_path:new URL(physicsWasm, document.baseURI)}')}`, map: null };
  },
});

/**
 * The texture decoders normally build small functions from text and fetch data: URLs, which strict
 * content policies forbid. These edits make them do the same work with plain code.
 */
const strictTextureDecoders = (): Plugin => {
  const swap = (code: string, from: string, to: string): string => {
    if (code.split(from).length !== 2) throw new Error(`A texture decoder has changed; not found: ${from.slice(0, 60)}`);
    return code.replace(from, () => to);
  };
  return {
    name: 'strict-texture-decoders',
    apply: 'build',
    transform(code, id) {
      if (!id.includes('zstddec.module')) return null;
      return {
        code: swap(code, 'fetch(`data:application/wasm;base64,${wasm}`).then((response) => response.arrayBuffer())',
          'Promise.resolve(Uint8Array.from(atob(wasm), (c) => c.charCodeAt(0)))'),
        map: null,
      };
    },
    generateBundle(_, bundle) {
      const file = Object.values(bundle).find((f) => f.type === 'asset' && /basis_transcoder.*\.js$/.test(f.fileName));
      if (file?.type !== 'asset') return this.error('The texture transcoder is missing from the build.');
      let code = typeof file.source === 'string' ? file.source : new TextDecoder().decode(file.source);
      code = swap(code, 'let[args,invokerFnBody]=createJsInvoker(argTypes,isClassMethodFunc,returns,isAsync);args.push(invokerFnBody);var invokerFn=newFunc(Function,args)(...closureArgs);', `
        var first=isClassMethodFunc?1:2;
        var invokerFn=function(...given){
          if(given.length!==argCount-2)throwBindingError("function "+humanName+" called with "+given.length+" arguments, expected "+(argCount-2));
          var destructors=needsDestructorStack?[]:null;
          var wired=isClassMethodFunc?[argTypes[1]["toWireType"](destructors,this)]:[];
          for(var i=0;i<argCount-2;++i)wired.push(argTypes[i+2]["toWireType"](destructors,given[i]));
          var rv=cppInvokerFunc(cppTargetFunc,...wired);
          if(needsDestructorStack)runDestructors(destructors);
          else for(var i=first;i<argTypes.length;++i)if(argTypes[i].destructorFunction!==null)argTypes[i].destructorFunction(wired[i-first]);
          if(returns)return argTypes[0]["fromWireType"](rv);
        };`);
      code = swap(code, 'var invokerFunction=newFunc(Function,params)(...args);', `
        var invokerFunction=function(obj,func,destructorsRef,from){
          var list=kind===0?[obj]:[];
          for(var i=0,offset=0;i<argCount;++i){list.push(types[i].readValueFromPointer(from+offset));offset+=types[i]["argPackAdvance"]}
          var rv=kind===1?new func(...list):func.call(...list);
          if(!retType.isVoid)return emval_returnValue(retType,destructorsRef,rv);
        };`);
      file.source = code;
    },
  };
};

export default defineConfig({
  // Relative paths let the build run from any subfolder of a static host.
  base: './',
  plugins: [physicsAsFile(), strictTextureDecoders()],
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
});
