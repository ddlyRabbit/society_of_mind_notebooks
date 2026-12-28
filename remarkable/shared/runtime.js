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
