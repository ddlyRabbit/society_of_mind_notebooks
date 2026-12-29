// The phones run Gemma through LiteRT-LM, which limits an answer with a regular
// expression. The Ubuntu app limits the same answers with llama.cpp's grammar
// rules. This turns one into the other, so every platform keeps one set of rules.
// Only rules without recursion are accepted; all of this app's rules are that.
const SPECIAL=/[.*+?^${}()|[\]\\\/]/g;
export function grammarRegex(grammar){
 const rules=new Map();
 for(const line of String(grammar).split('\n')){if(!line.trim())continue;const m=/^([A-Za-z][\w-]*)\s*::=\s*(.+)$/.exec(line);if(!m)throw Error('Unsupported answer rule');rules.set(m[1],m[2]);}
 if(!rules.has('root'))throw Error('Unsupported answer rule');
 const active=new Set();
 function literal(s){return s.replace(/\\(n|r|t|"|\\|x[0-9a-fA-F]{2})/g,(_,c)=>({n:'\n',r:'\r',t:'\t','"':'"','\\':'\\'})[c]??String.fromCharCode(parseInt(c.slice(1),16))).replace(SPECIAL,'\\$&').replace(/\n/g,'\\n').replace(/\r/g,'\\r').replace(/\t/g,'\\t');}
 // Rust-style regular expressions write \u250 as \u{250}.
 const set=s=>s.replace(/\\u([0-9a-fA-F]{4})/g,'\\u{$1}').replace(/\\\[/g,'\\[');
 function expand(name){
  if(!rules.has(name)||active.has(name))throw Error('Unsupported answer rule');active.add(name);
  const src=rules.get(name);let i=0;
  const space=()=>{while(src[i]===' '||src[i]==='\t')i++;};
  function alternatives(end){
   const parts=[];let run='';
   for(;;){space();const c=src[i];
    if(c===undefined||c===end){if(end&&c!==end)throw Error('Unsupported answer rule');parts.push(run);if(end)i++;return '(?:'+parts.join('|')+')';}
    if(c==='|'){parts.push(run);run='';i++;continue;}
    let item;
    if(c==='"'){let j=i+1;while(src[j]!=='"'){if(src[j]===undefined)throw Error('Unsupported answer rule');j+=src[j]==='\\'?2:1;}item='(?:'+literal(src.slice(i+1,j))+')';i=j+1;}
    else if(c==='['){let j=i+1;while(src[j]!==']'){if(src[j]===undefined)throw Error('Unsupported answer rule');j+=src[j]==='\\'?2:1;}item=set(src.slice(i,j+1));i=j+1;}
    else if(c==='('){i++;item=alternatives(')');}
    else {const m=/^[A-Za-z][\w-]*/.exec(src.slice(i));if(!m)throw Error('Unsupported answer rule');i+=m[0].length;item=expand(m[0]);}
    const q=/^(?:[*+?]|\{\d+(?:,\d*)?\})/.exec(src.slice(i));if(q){item+=q[0];i+=q[0].length;}
    run+=item;
   }
  }
  const out=alternatives();active.delete(name);return out;
 }
 return expand('root');
}
