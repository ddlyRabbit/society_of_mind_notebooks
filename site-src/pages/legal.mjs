// The frame of the two long texts: a summary, a list of headings, then numbered sections.
// "us" are the ways to reach the owner, the same in both.
export const page=({title,from,short,parts})=>`
<section class="sheet pagehead"><div class="wrap"><h1>${title}</h1><p class="lede">In force from ${from}.</p></div></section>
<section class="band flush"><div class="wrap legal">
<h2>In short</h2><ul>${short.map(x=>`<li>${x}</li>`).join('')}</ul>
<nav aria-label="Sections"><ol>${parts.map(([id,h])=>`<li><a href="#${id}">${h}</a></li>`).join('')}</ol></nav>
${parts.map(([id,h,...text],i)=>`<h2 id="${id}">${i+1}. ${h}</h2>${text.map(t=>/^<(ul|table|p)/.test(t)?t:`<p>${t}</p>`).join('')}`).join('\n')}
</div></section>`;
export const list=l=>`<ul>${l.filter(Boolean).map(x=>`<li>${x}</li>`).join('')}</ul>`;
export const mail=l=>`<a href="mailto:${l.email}">${l.email}</a>`;
export const chat=l=>`<a href="${l.whatsapp}">WhatsApp ${l.phone}</a>`;
