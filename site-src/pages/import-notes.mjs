export const meta={
 title:'Import Obsidian, OneNote, Apple Notes or Samsung Notes into Notebooks',
 description:'Move notes into Notebooks from an Obsidian vault, a OneNote package, an Apple Notes library or Samsung Notes files. See what to export and what to check.',
 crumb:'Import notes'
};
export const body=()=>`
<section class="sheet pagehead"><div class="wrap">
<h1>Import notes into Notebooks</h1>
<p class="lede">In your library, choose <strong>Import notes</strong> and select the app you used. Here’s what to bring from each one.</p>
<nav class="row" aria-label="Import from"><a href="#obsidian">Obsidian</a><a href="#onenote">OneNote</a><a href="#apple-notes">Apple Notes</a><a href="#samsung-notes">Samsung Notes</a></nav>
</div></section>
<section class="band flush"><div class="wrap legal">
<h2 id="obsidian">Obsidian</h2>
<p>Your vault is already a folder. You can use it directly.</p>
<ol><li>Find the vault folder that contains your Markdown files and attachments.</li>
<li>Choose <strong>Obsidian</strong> in Notebooks and select the whole vault folder.</li>
<li>Open a folder in your new library. Each Markdown note becomes a notebook. PDFs come across as PDFs. Your original vault stays where it is.</li></ol>
<h2 id="onenote">Microsoft OneNote</h2>
<ol><li>In OneNote on Windows, open a notebook and choose <strong>File</strong>, then <strong>Export</strong>.</li>
<li>Select <strong>Notebook</strong>, then <strong>OneNote Package (.onepkg)</strong>. Export each notebook you want to move.</li>
<li>Choose <strong>OneNote</strong> in Notebooks and select the packages together.</li></ol>
<p>Using a personal account without a Windows PC? In OneDrive on the web, put the notebooks in one folder. Open it and choose <strong>Download</strong>. Select the resulting ZIP file in Notebooks.</p>
<h2 id="apple-notes">Apple Notes</h2>
<p>On a Mac, the <a href="/download#mac">Notebooks app for Mac</a> can read your Notes library with its folders.</p>
<ol><li>Choose <strong>Apple Notes</strong>, then <strong>Choose folder</strong>. The window opens on the Notes folder.</li>
<li>Click <strong>Open</strong>. If macOS asks for permission to read the data, choose <strong>Allow</strong> to continue.</li></ol>
<p>To move notes to another device, you can export Markdown files on macOS 26. In each Notes folder, select the notes and choose <strong>File</strong>, <strong>Export as</strong>, then <strong>Markdown</strong>. Keep the folder names and import the files under Apple Notes.</p>
<h2 id="samsung-notes">Samsung Notes</h2>
<ol><li>Open a folder on your Samsung phone or tablet. Unlock any notes you want to bring across.</li>
<li>Open the three-dot menu, choose <strong>Edit</strong> and select all. Save as <strong>Samsung Notes file</strong> in a new folder with the same name.</li>
<li>Repeat for each folder. In Notebooks, choose <strong>Samsung Notes</strong> and select the parent folder. If you can only pick files, zip the folders together and choose the ZIP file.</li></ol>
<h2>Where your notes go</h2>
<p>Each note goes into the folder that held it, however deep that folder was. A OneNote section becomes a folder, and each of its pages a notebook. When two folders share a name, the folder above them is added in brackets, such as <strong>Notes (Year 1)</strong>. Notes you imported before stay where they are, and importing again adds only what is new or changed.</p>
<h2>Check your notes before deleting anything</h2>
<p>Keep a backup of the originals. Read the import report and compare a few notes side by side, especially ones with pictures, text boxes, attachments or PDF pages. Some items may be missing, and locked notes can be skipped.</p>
<p><a href="/privacy">Where Notebooks stores your data</a></p>
</div></section>
<section class="band tint"><div class="wrap close"><h2>Ready to move your notes?</h2><a class="btn" href="/download">Download Notebooks</a></div></section>`;
