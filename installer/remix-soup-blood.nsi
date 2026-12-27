; Remix Soup (Blood Edition) - Per-User Windows Installer (NSIS 3.x)
; Uses only stock MUI2.nsh and FileFunc.nsh (no third-party plugins).

Unicode True
SetCompressor /SOLID lzma
RequestExecutionLevel user

!ifndef PRODUCT_VERSION
  !define PRODUCT_VERSION "1.0.0"
!endif
!ifndef PRODUCT_VERSION_4
  !define PRODUCT_VERSION_4 "${PRODUCT_VERSION}.0"
!endif
!ifndef STAGING_DIR
  !define STAGING_DIR "..\release-stage"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "..\release-dist\Remix-Soup-Blood-Setup-v${PRODUCT_VERSION}.exe"
!endif
!ifndef ICON_FILE
  !define ICON_FILE "..\src-tauri\icons\icon.ico"
!endif

!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "Remix Soup (Blood Edition) ${PRODUCT_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Remix Soup Blood"
InstallDirRegKey HKCU "Software\Remix Soup Blood" "InstallDir"

!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\remix-soup-blood.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Remix Soup (Blood Edition)"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

VIProductVersion "${PRODUCT_VERSION_4}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Remix Soup (Blood Edition)"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Remix Soup (Blood Edition) Installer"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "djsoup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Copyright (c) djsoup"

Section "Remix Soup (Blood Edition)" SecCore
  SectionIn RO

  ; Stop any running instance so upgrade overwrites cleanly
  ExecWait '"$SYSDIR\taskkill.exe" /F /IM remix-soup-blood.exe' $0
  Sleep 400

  ; Remove stale Vite chunks from any previous install
  RMDir /r "$INSTDIR\dist"

  SetOutPath "$INSTDIR"
  File /r "${STAGING_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "Software\Remix Soup Blood" "InstallDir" "$INSTDIR"

  ; Start Menu shortcuts
  CreateDirectory "$SMPROGRAMS\Remix Soup Blood"
  CreateShortcut "$SMPROGRAMS\Remix Soup Blood\Remix Soup (Blood Edition).lnk" "$INSTDIR\remix-soup-blood.exe" "" "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED "" "Launch Remix Soup (Blood Edition)"
  CreateShortcut "$SMPROGRAMS\Remix Soup Blood\Uninstall Remix Soup (Blood Edition).lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0 "" "" "Uninstall Remix Soup (Blood Edition)"

  ; Add/Remove Programs entry (per-user HKCU)
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "DisplayName" "Remix Soup (Blood Edition)"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "Publisher" "djsoup"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "URLInfoAbout" "https://github.com/djsoup/remix-soup"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood" "EstimatedSize" "$0"
SectionEnd

Section "Desktop Shortcut" SecDesktop
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\Remix Soup (Blood Edition).lnk" "$INSTDIR\remix-soup-blood.exe" "" "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED "" "Launch Remix Soup (Blood Edition)"
SectionEnd

Section "Uninstall"
  ; Stop any running instance before removing files
  ExecWait '"$SYSDIR\taskkill.exe" /F /IM remix-soup-blood.exe' $0
  Sleep 400

  Delete "$DESKTOP\Remix Soup (Blood Edition).lnk"
  Delete "$SMPROGRAMS\Remix Soup Blood\Remix Soup (Blood Edition).lnk"
  Delete "$SMPROGRAMS\Remix Soup Blood\Uninstall Remix Soup (Blood Edition).lnk"
  RMDir "$SMPROGRAMS\Remix Soup Blood"

  RMDir /r "$INSTDIR\dist"
  Delete "$INSTDIR\remix-soup-blood.exe"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemixSoupBlood"
  DeleteRegKey HKCU "Software\Remix Soup Blood"
SectionEnd
