; Newspaper Reader installer: for the current user only, so no administrator password is needed
Unicode true
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!define NAME "Newspaper Reader"
!ifndef VER
  !define VER "1.1.0"
!endif
!define /ifndef SETUP "Newspaper Reader Setup.exe"
!define EXE "Newspaper Reader.exe"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\NewspaperReader"
!define APPKEY "Software\Classes\Applications\${EXE}"
!define WV2 "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "${NAME}"
OutFile "${SETUP}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Newspaper Reader"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
SetCompressor /SOLID lzma
ManifestDPIAware true
BrandingText "${NAME} ${VER}"
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "${NAME}"
VIAddVersionKey "FileDescription" "${NAME} Setup"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "LegalCopyright" ""
!define MUI_ICON "app\app.ico"
!define MUI_UNICON "app\app.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "side.bmp" ; SIDE
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "side.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Install Newspaper Reader"
!define MUI_WELCOMEPAGE_TEXT "Open any newspaper PDF, click a story and read it in large, clear text. It works without the internet, and your papers stay on this computer.$\r$\n$\r$\nClose Newspaper Reader if it is open, then click Next."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Open Newspaper Reader now"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Section "Newspaper Reader" Main
  SectionIn RO
  SetOutPath "$INSTDIR"
  ; the app may still be closing after "Download and install": wait up to 30 seconds for its file to be free
  StrCpy $1 0
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ${Do}
      ClearErrors
      FileOpen $0 "$INSTDIR\${EXE}" a
      ${IfNot} ${Errors}
        FileClose $0
        ${ExitDo}
      ${EndIf}
      Sleep 500
      IntOp $1 $1 + 1
      ${If} $1 > 60
        MessageBox MB_OK|MB_ICONEXCLAMATION "Newspaper Reader is still open. Close it, then run this installer again." /SD IDOK
        SetErrorLevel 3
        Abort
      ${EndIf}
    ${Loop}
  ${EndIf}
  ClearErrors
  File "/oname=${EXE}" "app\target\x86_64-pc-windows-gnu\release\newspaper-reader.exe"
  File "build\WebView2Loader.dll"
  File "/oname=Licences.txt" "licences\Licences.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\${NAME}.lnk" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${NAME}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Newspaper Reader"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" $0
  ; adds the app to "Open with" for PDFs; the usual PDF program stays the default
  WriteRegStr HKCU "${APPKEY}" "FriendlyAppName" "${NAME}"
  WriteRegStr HKCU "${APPKEY}\shell\open\command" "" '"$INSTDIR\${EXE}" "%1"'
  WriteRegStr HKCU "${APPKEY}\SupportedTypes" ".pdf" ""
  ; the engine that draws the window comes with Windows 11 and updated Windows 10
  SetRegView 32
  ReadRegStr $0 HKLM "${WV2}" "pv"
  SetRegView 64
  ${If} $0 == ""
    ReadRegStr $0 HKCU "${WV2}" "pv"
  ${EndIf}
  ${If} $0 == ""
    MessageBox MB_YESNO|MB_ICONINFORMATION "Newspaper Reader needs Microsoft Edge WebView2, which was not found on this computer.$\r$\n$\r$\nOpen Microsoft's download page now?" /SD IDNO IDNO skip
    ExecShell "open" "https://developer.microsoft.com/microsoft-edge/webview2/#download"
    skip:
  ${EndIf}
SectionEnd

Section "Desktop shortcut" Desk
  CreateShortcut "$DESKTOP\${NAME}.lnk" "$INSTDIR\${EXE}"
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${Main} "The app and its Start menu entry."
  !insertmacro MUI_DESCRIPTION_TEXT ${Desk} "Puts an icon on the desktop."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Var Update
Function .onInit
  SetRegView 64
  ; "/UPDATE" comes from the app's own update button
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/UPDATE" $1
  ${If} ${Errors}
    StrCpy $Update 0
  ${Else}
    StrCpy $Update 1
    ; keep the desktop as it is: no new icon if it was removed
    ${IfNot} ${FileExists} "$DESKTOP\${NAME}.lnk"
      SectionSetFlags ${Desk} 0
    ${EndIf}
  ${EndIf}
FunctionEnd
Function .onInstSuccess
  ${If} $Update == 1
    Exec '"$INSTDIR\${EXE}" --updated'
  ${EndIf}
FunctionEnd
Function un.onInit
  SetRegView 64
FunctionEnd

Section "Uninstall"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\WebView2Loader.dll"
  Delete "$INSTDIR\Licences.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${NAME}.lnk"
  Delete "$DESKTOP\${NAME}.lnk"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "${APPKEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove your kept papers, bookmarks, clippings list and settings?$\r$\n$\r$\nFiles in Documents\Newspaper Clippings always stay." /SD IDNO IDNO keep
    RMDir /r "$LOCALAPPDATA\NewspaperReader"
  keep:
SectionEnd
