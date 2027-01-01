import type { Plugin } from 'vite';

/**
 * The texture decoders normally build small functions from text and fetch data: URLs, which strict
 * content policies forbid. These edits make them do the same work with plain code.
 */
export const strictTextureDecoders = (): Plugin => {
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
