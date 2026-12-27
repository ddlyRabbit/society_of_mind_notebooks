()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});c.canvas.width=c.canvas.height=1;
const px=(...cols)=>{c.clearRect(0,0,1,1);for(const x of cols){c.fillStyle=x;c.fillRect(0,0,1,1);}return [...c.getImageData(0,0,1,1).data].slice(0,3);};
const lum=v=>v.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4;}).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0),ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((m,n)=>n-m);return (x+.05)/(y+.05);};
const out=[];const card=document.querySelector('.meeting-card');const w=document.createTreeWalker(card,NodeFilter.SHOW_TEXT);const seen=new Set();
const check=(n,color,label)=>{const layers=[];let grads=[null];for(let e=n;e;e=e.parentElement){const s=getComputedStyle(e);if(s.backgroundImage.includes('gradient')){grads=s.backgroundImage.match(/(rgba?|color|oklab|oklch)\([^()]*\)/g);layers.unshift('GRAD');break;}layers.unshift(s.backgroundColor);if(/^rgb\(/.test(s.backgroundColor)||/^color\(srgb [\d. ]+\)$/.test(s.backgroundColor))break;}
 for(const g of grads){const bg=layers.map(l=>l==='GRAD'?g:l),r=ratio(px(...bg,color),px(...bg));out.push([+r.toFixed(2),label]);}};
while(w.nextNode()){const t=w.currentNode.textContent.trim(),e=w.currentNode.parentElement;if(!t||!e.getClientRects().length)continue;let o=1;for(let x=e;x;x=x.parentElement)o*=+getComputedStyle(x).opacity;if(o<1&&e.disabled)continue;const k=e.className+getComputedStyle(e).color+e.parentElement.className;if(seen.has(k))continue;seen.add(k);check(e,getComputedStyle(e).color,t.slice(0,30)+(o<1?' opacity '+o:''));}
for(const i of card.querySelectorAll('.meeting-pad input')){check(i,getComputedStyle(i).color,'input');check(i,getComputedStyle(i,'::placeholder').color,'placeholder');}
return out.sort((a,b)=>a[0]-b[0]).slice(0,5);}
