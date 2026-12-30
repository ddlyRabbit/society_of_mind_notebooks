// Small host shims required by shared pure reducers. Never evaluate private
// input as code; callers pass serialized JSON to the exported functions.
if (!Object.hasOwn) Object.hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
if (!Object.fromEntries) Object.fromEntries = function (entries) {
    const out={}; for(const pair of entries) Object.defineProperty(out,pair[0],{value:pair[1],enumerable:true,writable:true,configurable:true}); return out;
};
if (!Array.prototype.flatMap) Object.defineProperty(Array.prototype,"flatMap",{value:function(fn){return Array.prototype.concat.apply([],this.map(fn));}});
if (!Array.prototype.findLast) Object.defineProperty(Array.prototype, "findLast", {value: function(test, receiver) {
    for (let i = this.length - 1; i >= 0; --i)
        if (test.call(receiver, this[i], i, this)) return this[i];
}});
// The shared code counts on equal items keeping their order, as browsers promise. Where the engine here does not,
// pages made together would change places.
if (![5, 12, 40, 300].every(function(n) {
    const list = []; for (let i = 0; i < n; i++) list.push({key: i % 3, at: i});
    return list.sort((a, b) => a.key - b.key).every((x, i, all) => !i || all[i - 1].key < x.key || all[i - 1].at < x.at);
})) Object.defineProperty(Array.prototype, "sort", {configurable: true, writable: true, value: function(compare) {
    const order = compare || ((a, b) => { const x = String(a), y = String(b); return x < y ? -1 : x > y ? 1 : 0; });
    const known = []; let missing = 0;
    for (let i = 0; i < this.length; i++) if (this[i] === undefined) missing++; else known.push(this[i]);
    let from = known, to = new Array(known.length);
    for (let width = 1; width < known.length; width *= 2) {
        for (let start = 0; start < known.length; start += 2 * width) {
            const middle = Math.min(start + width, known.length), end = Math.min(start + 2 * width, known.length);
            for (let i = start, j = middle, k = start; k < end; k++) to[k] = i < middle && (j >= end || order(from[i], from[j]) <= 0) ? from[i++] : from[j++];
        }
        const swap = from; from = to; to = swap;
    }
    for (let i = 0; i < from.length; i++) this[i] = from[i];
    for (let i = from.length; i < from.length + missing; i++) this[i] = undefined;
    return this;
}});
if (!Array.prototype.findLastIndex) Object.defineProperty(Array.prototype, "findLastIndex", {value: function(test, receiver) {
    for (let i = this.length - 1; i >= 0; --i)
        if (test.call(receiver, this[i], i, this)) return i;
    return -1;
}});
if (!Array.prototype.at) Object.defineProperty(Array.prototype, "at", {value: function(n) { return this[n < 0 ? this.length + n : n]; }});
if (!String.prototype.trimEnd) Object.defineProperty(String.prototype, "trimEnd", {value: function() { return this.replace(/\s+$/, ""); }});
if (!String.prototype.trimStart) Object.defineProperty(String.prototype, "trimStart", {value: function() { return this.replace(/^\s+/, ""); }});
if (!String.prototype.matchAll) Object.defineProperty(String.prototype, "matchAll", {value: function(expression) {
    const find = new RegExp(expression.source, expression.flags), out = [];
    for (let m; (m = find.exec(this)) !== null;) { out.push(m); if (!m[0]) find.lastIndex++; }
    return out;
}});
// The engine here doesn't know the names of scripts in a pattern, and the shared code names those that write without spaces.
(function(global) {
    const Known = RegExp;
    try { new Known("[\\p{Script=Han}]", "u"); return; } catch (e) {}
    const scripts = {
        Han: "\\u2e80-\\u2fd5\\u3005\\u3007\\u3021-\\u3029\\u3038-\\u303b\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufad9\\u{20000}-\\u{323af}",
        Hiragana: "\\u3041-\\u3096\\u309d-\\u309f\\u{1b001}-\\u{1b11f}",
        Katakana: "\\u30a1-\\u30fa\\u30fd-\\u30ff\\u31f0-\\u31ff\\u32d0-\\u32fe\\u3300-\\u3357\\uff66-\\uff6f\\uff71-\\uff9d",
        Thai: "\\u0e01-\\u0e3a\\u0e40-\\u0e5b"
    };
    const named = function(source, flags) {
        return new Known(typeof source === "string" ? source.replace(/\\p\{Script=(\w+)\}/g, (all, name) => scripts[name] || all) : source, flags);
    };
    named.prototype = Known.prototype;
    global.RegExp = named;
})(this);
if (typeof TextEncoder === "undefined") {
    // Matches the browser encoder's substitution of isolated surrogates.
    var TextEncoder = function(){};
    TextEncoder.prototype.encode = function (value) {
        let s=String(value===undefined?"":value), out=[];
        for(let i=0;i<s.length;i++){
            let n=s.charCodeAt(i);
            if(n>=0xd800&&n<=0xdbff){
                if(i+1<s.length){let b=s.charCodeAt(i+1);if(b>=0xdc00&&b<=0xdfff){n=0x10000+((n-0xd800)<<10)+b-0xdc00;i++;}else n=0xfffd;}else n=0xfffd;
            }else if(n>=0xdc00&&n<=0xdfff)n=0xfffd;
            if(n<128)out.push(n);
            else if(n<2048)out.push(192|(n>>6),128|(n&63));
            else if(n<65536)out.push(224|(n>>12),128|((n>>6)&63),128|(n&63));
            else out.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63));
        }
        return new Uint8Array(out);
    };
}
{
    var SoMUrl=function(value){
        const u=__somPlatform.parseUrl(String(value));
        if(!u.valid)throw Error("Invalid HTTPS URL");
        this.href=u.href;this.protocol=u.protocol;this.hostname=u.hostname;
        this.username=u.username;this.password=u.password;this.origin=u.origin;this.pathname=u.pathname;
        const keys=[];for(let i=0;i<u.keys.length;i++)keys.push(String(u.keys[i]));
        this.searchParams={keys:function(){return keys;},has:function(k){return keys.indexOf(k)!==-1;},get:function(k){return u.query[k]===undefined?null:u.query[k];}};
    };
}
