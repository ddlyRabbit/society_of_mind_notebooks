export const meta={title:'Notebooks source code: read it, improve it, run your own',description:'The code of every Notebooks app is public on GitHub. Read it, help improve it, or run your own version, for any noncommercial use.',crumb:'Source code'};
const f3=l=>`<div class="facts">${l.map(([h,t])=>`<div><h3>${h}</h3><p>${t}</p></div>`).join('')}</div>`;
export const body=({SOURCE})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>The code is in the open</h1><p class="lede">Anyone can read how Notebooks works, and help make it better.</p><div class="row"><a class="btn" href="${SOURCE}">Source code on GitHub</a><a class="btn line" href="${SOURCE}/blob/main/CONTRIBUTING.md">How to help</a></div></div></section>

<section class="band"><div class="wrap"><div class="head"><h2>What you can do</h2></div>${f3([['Look inside','See for yourself what happens to your notes.'],['Improve it','Fix a problem, add a feature or translate it.'],['Run your own','Fork it, change it and use your own version.']])}</div></section>

<section class="band tint"><div class="wrap"><div class="head"><h2>What’s in it</h2></div>${f3([['Every app','Android, Ubuntu, Mac, Windows, reMarkable and the web.'],['This website','The community included.'],['Parts by others','They keep <a href="/licences.txt">their own licences</a>.']])}</div></section>

<section class="band"><div class="wrap close"><h2>Free for noncommercial use</h2><p class="lede">Commercial use needs our permission. The name and logo aren’t included.</p><div class="row"><a class="btn line" href="${SOURCE}/blob/main/LICENSE">Read the licence</a></div></div></section>`;
