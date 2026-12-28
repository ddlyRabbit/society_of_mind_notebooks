; Removing the app also removes the models it downloaded, which are gigabytes. The notes stay in
; .societyofmind in the person's folder, for this app when it is installed again or for the Store's copy. An update removes neither.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\Society of Mind\Notebooks"
    RMDir "$LOCALAPPDATA\Society of Mind"
  ${endIf}
!macroend

; The installer is a 32-bit program, and asks PowerShell whether the app is open. On a Snapdragon PC the 32-bit
; PowerShell takes a minute or more for each question, so ask the PC's own one.
!include "getProcessInfo.nsh"
Var pid
!macro customCheckAppRunning
  ${if} ${FileExists} "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    StrCpy $PowerShellPath "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
  ${endIf}
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend
