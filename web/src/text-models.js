// The local models that can write meeting notes. A device uses exactly one:
// Gemma 4 on Ubuntu computers with enough memory and on phones, Qwen3.5 on other
// computers. Phones use a different file of the same model; see phone-gemma.js.
export const TEXT_MODELS=Object.freeze({
 'qwen3.5-2b':{name:'Qwen3.5 2B',bytes:1396198496},
 'gemma-4-e4b':{name:'Gemma 4 E4B',bytes:4590807392,withPictures:5150682240}
});
/** On a Mac Gemma comes with its picture part, which reads handwriting. */
export const isTextSize=(id,bytes)=>isTextModel(id)&&[TEXT_MODELS[id].bytes,TEXT_MODELS[id].withPictures].includes(bytes)&&bytes>0;
export const isTextModel=id=>typeof id==='string'&&Object.hasOwn(TEXT_MODELS,id);
