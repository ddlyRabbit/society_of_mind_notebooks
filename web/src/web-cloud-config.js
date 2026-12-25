// Public browser OAuth registration identifiers only. Until the owner registers
// the exact deployment origin, keep enabled=false and origin empty.
// The existing Learn web client belongs to the same Google Cloud project as the
// native Drive.file app. Do not use a different project's root marker.
export const webCloudConfig=Object.freeze({
 google:Object.freeze({
  enabled:false,
  origin:'',
  clientId:'1029426721779-4bbc11tes012flcho0f3n4k7o13n0j0q.apps.googleusercontent.com',
  pickerProjectNumber:'',
  pickerApiKey:'',
  // Restricted scope must remain disabled until Google has actually approved
  // the exact public OAuth client/origin and its restricted-scope use.
  wholeDriveEnabled:false,
  wholeDriveVerified:false
 }),
 // The standalone membership web identity and Microsoft SPA OAuth need separate
 // registered exact-origin setup; neither is silently enabled by Drive consent.
 membership:Object.freeze({enabled:false}),
 microsoft:Object.freeze({enabled:false,origin:'',clientId:'',redirectUri:'',fullAccess:false})
});
