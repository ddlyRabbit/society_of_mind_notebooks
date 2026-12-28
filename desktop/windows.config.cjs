'use strict';
// How the app is packed for Windows: one installer for Intel, AMD and Snapdragon PCs, and a package
// for each of them for the Microsoft Store.
//   npm run pack:win     dist/Notebooks-<version>-windows.exe
//   npm run pack:store   dist/Notebooks-<version>-store-x64.appx and -arm64.appx
const {build}=require('./package.json');
module.exports={...build,
 extraResources:build.extraResources.map(r=>r.from==='native-bin'?{from:'native-win/${arch}',to:'native-bin'}:r),
 win:{icon:'src/icon.png',target:['nsis'],artifactName:'Notebooks-${version}-windows.exe'},
 nsis:{oneClick:true,perMachine:false,differentialPackage:false,runAfterFinish:true,createDesktopShortcut:true,shortcutName:'Notebooks',uninstallDisplayName:'Notebooks',include:'resources/installer.nsh',deleteAppDataOnUninstall:false},
 // The names Partner Center gave the app, under Product identity. They are part of every copy and
 // no secret. displayName is the name reserved there. The Store signs the packages itself.
 appx:{identityName:'SocietyofMind.SoMNotebooks',publisher:'CN=1A1F780D-D927-4D1C-B862-98E9199A0A45',publisherDisplayName:'Society of Mind',displayName:'SoM Notebooks',applicationId:'Notebooks',
  backgroundColor:'#57449C',languages:['en-US'],minVersion:'10.0.17763.0',maxVersionTested:'10.0.26100.0',capabilities:['runFullTrust','internetClient','microphone','webcam'],artifactName:'Notebooks-${version}-store-${arch}.${ext}'},
};
for(const k of ['linux','deb','mac','dmg'])delete module.exports[k];
