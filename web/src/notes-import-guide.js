// How to get the notes out of each app, in the order someone does it. Makers move their menus, so every name here is checked
// on a real device before a release.
/** → [{title?,steps:[…],note?}] and what is chosen at the end: 'files', 'folder' or both. */
export function guideFor(from,{platform='web',phone=false,folders=true}={}){
 if(from==='onenote')return {name:'OneNote',pick:['files'],parts:[
  {title:'On a Windows PC',steps:['Open your notebook in OneNote.','Press File, then Export.','Choose Notebook, then OneNote Package (.onepkg).','Press Export and save it. Do this for each notebook, then choose them all here.']},
  {title:'Without a Windows PC, for personal accounts',steps:['Open OneDrive in a browser.','Put your notebooks in one folder.','Open the folder and press Download.','Choose the zip here.']}]};
 if(from==='samsung'){
  const zip=phone&&!folders||platform==='web'&&!folders;
  return {name:'Samsung Notes',pick:zip?['files']:['folder','files'],parts:[{title:'On the phone or tablet',steps:['Open a folder in Samsung Notes and unlock any locked notes.','Press ⋮, then Edit, and select all.','Save them as Samsung Notes file, in a new folder with the same name.',zip?'Repeat for each folder, make one zip of them all, then choose it here.':'Repeat for each folder, then choose the folder that holds them all.']}]};
 }
 throw Error('Unknown app');
}
export const WRONG={onenote:'No OneNote notebook in this file. Choose a .onepkg, .one or .zip.',samsung:'No Samsung Notes file in here. Choose .sdocx files, their folder or a .zip.'};
