export const meta={title:'Features of Notebooks: ink, text, PDFs and meetings',description:'Pen, marker and lasso, typed text and tables, handwriting to text, PDF notes, on-device meeting notes, search, folders and full export.'};
const f3=l=>`<div class="facts gap2">${l.filter(Boolean).map(([h,t])=>`<div><h3>${h}</h3><p>${t}</p></div>`).join('')}</div>`;
export const body=({pic,win,film,show,films,facts})=>`
<section class="sheet pagehead"><canvas class="ink" data-ink="nib" aria-hidden="true"></canvas><div class="wrap"><h1>Everything a page can hold</h1></div></section>

<section class="band tint"><div class="wrap two flip"><div class="stack"><h2>Draw</h2><p class="lede">Stylus pressure, or a mouse or finger.</p></div>${win('desk-diagram','A hand-drawn diagram of light bouncing through a telescope, with labels in purple and orange','(max-width:1000px) 92vw, 780px')}</div>
<div class="wrap">${f3([['Pen and marker','Five colours on the bar, any other behind the last.'],['Lasso','Circle it, then move, resize or delete it.'],['Undo','Every stroke is its own step.'],['Ink to text','On the device. Drawings stay as ink.']])}</div></section>

<section class="band"><div class="wrap two"><div class="stack"><h2>Type and insert</h2><p class="lede">Text goes where you click.</p><p>Headings, lists, to-dos, tables, pictures, photos and 14 fonts.</p></div>${win('desk-parts','A table of telescope parts with costs, above a to-do list with two items ticked','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band night"><div class="wrap"><div class="head"><h2>Meetings</h2><p class="lede">Record on any page, next to what you wrote.</p></div>
${film('film-meeting','The app recording a meeting, then writing its transcript and summary')}
${f3([['Three lists','Key points, action items, open questions. All editable.'],['Your notes steer it','What you write during the meeting guides the summary.'],['15 languages','English, Hindi, Spanish, French, German, Portuguese, Italian, Dutch, Russian, Arabic, Turkish, Indonesian, Japanese, Korean and Chinese. Other languages are translated into yours.'],['ChatGPT or Claude','Copy the transcript, paste the summary back.'],facts.web==='open'&&['In a browser too','The web app records to your Drive. '+(facts.syncApp?'An installed app writes the notes.':'The next Ubuntu update writes the notes.')]])}</div></section>

${facts.aiSwitch?`<section class="band"><div class="wrap"><div class="head"><h2>AI only on the devices you choose</h2><p class="lede">One switch per device. Off deletes the models. Transcription stays.</p></div></div></section>

`:''}${facts.sync?`<section class="band tint"><div class="wrap"><div class="head"><h2>Sync through your own Drive</h2><p class="lede">Notebooks, PDFs and recordings on every device.${facts.driveLater?' '+facts.driveLater:''}</p></div>
<div class="trio">${win('desk-diagram','A hand-drawn telescope diagram on an Ubuntu computer','(max-width:760px) 90vw, 700px')}<div class="hand tab">${pic('tablet-moon-38','A Moon sketch from the same notebook on a tablet','(max-width:760px) 60vw, 330px')}</div><div class="hand">${pic('phone-notebook-b','The same notebook on a phone','(max-width:760px) 26vw, 190px')}</div></div>
${f3([['Offline','Changes go up when you’re back.'],['Both sides kept','Two devices at once never overwrite each other.'],['Only its own files','Nothing else in your Drive is visible to it.']])}</div></section>

`:''}<section class="band"><div class="wrap two flip"><div class="stack"><h2>PDFs you can write on</h2><p class="lede">Same pens. The original never changes, and you can export a marked copy.</p></div>${win('desk-pdf','A PDF about observing the Moon with a highlight, a red circle and handwritten notes','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band tint"><div class="wrap"><div class="gallery"><figure class="big">${win('desk-library','The library with folders for astronomy, kitchen, reading and workshop','(max-width:1320px) 90vw, 1200px')}<figcaption><h3>Library</h3><p>Folders, sorting, drag to move.</p></figcaption></figure></div>
${f3([['Search inside','Titles, typed notes, tables and PDFs.'],['Folder passwords','A door, not encryption.'],['Paste a link','It becomes a PDF. In a browser, PDF links only. <a href="/#paste">Watch</a>'],['Bring in Obsidian','Notes, links and folders.'],['Trash','Restore anything.'],['Export all','Everything in one zip.']])}</div></section>

<section class="band"><div class="wrap two"><div class="stack"><h2>Dark mode</h2><p class="lede">The paper stays light, so your ink keeps its colours.</p></div>${win('dark-parts','The app in dark mode with the paper still light','(max-width:1000px) 92vw, 780px')}</div></section>

<section class="band night"><div class="wrap close"><h2>Meetings recorded right in your notebook</h2><a class="btn" href="/how-it-works">How it works</a></div></section>`;
