// One model writes meeting notes and reads handwriting on every device with room for it:
// Gemma 4 E4B. Phones use another file of the same model; see phone-gemma.js.
export const TEXT_MODEL='gemma-4-e4b';
export const TEXT_MODELS=Object.freeze({[TEXT_MODEL]:{name:'Gemma 4 E4B',bytes:4590807392}});
/** The part of Gemma that sees pictures, a file of its own on a computer. It reads handwriting. */
export const GEMMA_PICTURES=559874848;
export const isTextModel=id=>typeof id==='string'&&Object.hasOwn(TEXT_MODELS,id);
/** One short line for a device that cannot run it. A Mac shares its memory with its graphics chip and needs less. */
export const tooSmall=(gb=globalThis.Capacitor?.getPlatform?.()==='macos'?8:12)=>'Summaries and handwriting to text need '+gb+' GB of memory.';
