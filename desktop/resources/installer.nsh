; Removing the app also removes the models it downloaded, which are gigabytes. The notes stay in
; .societyofmind in the person's folder, for this app when it is installed again or for the Store's copy. An update removes neither.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\Society of Mind\Notebooks"
    RMDir "$LOCALAPPDATA\Society of Mind"
  ${endIf}
!macroend
