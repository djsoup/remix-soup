; Blood Soup - Per-User Windows Installer (NSIS 3.x)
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
  !define OUT_FILE "..\release-dist\Blood-Soup-Setup-v${PRODUCT_VERSION}.exe"
!endif
!ifndef ICON_FILE
  !define ICON_FILE "..\src-tauri\icons\icon.ico"
!endif
!ifndef HEADER_BMP
  !define HEADER_BMP "nsis-header.bmp"
!endif
!ifndef WELCOME_BMP
  !define WELCOME_BMP "nsis-welcome.bmp"
!endif

!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "Blood Soup ${PRODUCT_VERSION}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\Blood Soup"
InstallDirRegKey HKCU "Software\Blood Soup" "InstallDir"

!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${HEADER_BMP}"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${WELCOME_BMP}"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${WELCOME_BMP}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\blood-soup.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Launch Blood Soup"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

VIProductVersion "${PRODUCT_VERSION_4}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Blood Soup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Blood Soup Installer"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "djsoup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${PRODUCT_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Copyright (c) djsoup"

Section "Blood Soup" SecCore
  SectionIn RO

  ; Stop any running instance so upgrade overwrites cleanly
  ExecWait '"$SYSDIR\taskkill.exe" /F /IM blood-soup.exe' $0
  Sleep 400

  ; Remove stale Vite chunks from any previous install
  RMDir /r "$INSTDIR\dist"

  SetOutPath "$INSTDIR"
  File /r "${STAGING_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "Software\Blood Soup" "InstallDir" "$INSTDIR"

  ; Start Menu shortcuts
  CreateDirectory "$SMPROGRAMS\Blood Soup"
  CreateShortcut "$SMPROGRAMS\Blood Soup\Blood Soup.lnk" "$INSTDIR\blood-soup.exe" "" "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED "" "Launch Blood Soup"
  CreateShortcut "$SMPROGRAMS\Blood Soup\Uninstall Blood Soup.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\icon.ico" 0 "" "" "Uninstall Blood Soup"

  ; Add/Remove Programs entry (per-user HKCU)
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "DisplayName" "Blood Soup"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "DisplayVersion" "${PRODUCT_VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "Publisher" "djsoup"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "URLInfoAbout" "https://github.com/djsoup/remix-soup"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "NoRepair" 1

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup" "EstimatedSize" "$0"
SectionEnd

Section "Desktop Shortcut" SecDesktop
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\Blood Soup.lnk" "$INSTDIR\blood-soup.exe" "" "$INSTDIR\icon.ico" 0 SW_SHOWMINIMIZED "" "Launch Blood Soup"
SectionEnd

Section "Uninstall"
  ; Stop any running instance before removing files
  ExecWait '"$SYSDIR\taskkill.exe" /F /IM blood-soup.exe' $0
  Sleep 400

  Delete "$DESKTOP\Blood Soup.lnk"
  Delete "$SMPROGRAMS\Blood Soup\Blood Soup.lnk"
  Delete "$SMPROGRAMS\Blood Soup\Uninstall Blood Soup.lnk"
  RMDir "$SMPROGRAMS\Blood Soup"

  RMDir /r "$INSTDIR\dist"
  Delete "$INSTDIR\blood-soup.exe"
  Delete "$INSTDIR\icon.ico"
  Delete "$INSTDIR\README.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"

  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BloodSoup"
  DeleteRegKey HKCU "Software\Blood Soup"
SectionEnd
